import { describe, it, expect } from "vitest";
import { calculatePayroll, payStatus, runningBalance, PayrollInput, AttStatus } from "@/lib/payroll-calc";

// December 2026: 31 days, Sundays = 6, 13, 20, 27
const D = (d: number) => new Date(Date.UTC(2026, 11, d));
const SUNDAYS = [6, 13, 20, 27];

function attendance(map: Record<number, AttStatus>, otOn: Record<number, number> = {}) {
  const rows = [];
  for (let d = 1; d <= 31; d++) {
    if (SUNDAYS.includes(d) && !map[d]) continue;
    rows.push({ date: D(d), status: map[d] ?? "PRESENT", otHours: otOn[d] ?? 0 });
  }
  return rows;
}

const base: PayrollInput = {
  year: 2026,
  month: 12,
  salaryType: "MONTHLY",
  basic: 20000,
  hra: 5000,
  conveyance: 1000,
  otherAllowance: 0,
  otRatePerHour: 0,
  joiningDate: new Date(Date.UTC(2024, 0, 1)),
  weeklyOffDay: 0,
  holidays: [],
  attendance: attendance({}),
};

describe("calculatePayroll - monthly staff", () => {
  it("full month present gives full salary, Sundays paid as weekly off", () => {
    const r = calculatePayroll(base);
    expect(r.daysInMonth).toBe(31);
    expect(r.weeklyOffs).toBe(4);
    expect(r.presentDays).toBe(27);
    expect(r.payableDays).toBe(31);
    expect(r.grossEarnings).toBe(26000);
    expect(r.leaveDeduction).toBe(0);
    expect(r.netSalary).toBe(26000);
  });

  it("absent and half days are deducted pro-rata on fixed earnings", () => {
    const r = calculatePayroll({ ...base, attendance: attendance({ 2: "ABSENT", 3: "ABSENT", 4: "HALF_DAY" }) });
    expect(r.presentDays).toBe(24.5);
    expect(r.absentDays).toBe(2.5);
    expect(r.payableDays).toBe(28.5);
    expect(r.leaveDeduction).toBe(2096.77); // 26000 / 31 * 2.5
    expect(r.netSalary).toBe(23903.23);
  });

  it("unmarked working days count as absent; holidays are paid", () => {
    const att = attendance({}).filter((a) => a.date.getUTCDate() !== 10 && a.date.getUTCDate() !== 25);
    const r = calculatePayroll({ ...base, attendance: att, holidays: [D(25)] });
    expect(r.holidays).toBe(1);
    expect(r.absentDays).toBe(1);
    expect(r.payableDays).toBe(30);
    expect(r.leaveDeduction).toBe(838.71);
  });

  it("paid leave is paid, unpaid leave is deducted", () => {
    const r = calculatePayroll({ ...base, attendance: attendance({ 7: "PAID_LEAVE", 8: "UNPAID_LEAVE" }) });
    expect(r.paidLeaveDays).toBe(1);
    expect(r.unpaidLeaveDays).toBe(1);
    expect(r.payableDays).toBe(30);
    expect(r.leaveDeduction).toBe(838.71);
  });

  it("overtime with auto rate = basic / days / 8", () => {
    const r = calculatePayroll({ ...base, attendance: attendance({}, { 1: 4, 2: 6 }) });
    expect(r.otHours).toBe(10);
    expect(r.otRate).toBe(80.65);
    expect(r.otAmount).toBe(806.5);
    expect(r.grossEarnings).toBe(26806.5);
  });

  it("overtime with fixed rate and bonus", () => {
    const r = calculatePayroll({ ...base, otRatePerHour: 100, bonus: 1500, attendance: attendance({}, { 5: 3 }) });
    expect(r.otAmount).toBe(300);
    expect(r.bonus).toBe(1500);
    expect(r.netSalary).toBe(27800);
  });

  it("joining mid-month: days before joining are not paid", () => {
    const r = calculatePayroll({ ...base, joiningDate: D(15) });
    expect(r.absentDays).toBe(14);
    expect(r.payableDays).toBe(17);
    expect(r.netSalary).toBe(14258.06); // 26000 / 31 * 17
  });
});

describe("calculatePayroll - daily staff", () => {
  it("pays daily rate for present + paid leave only (weekly offs unpaid)", () => {
    const r = calculatePayroll({
      ...base,
      salaryType: "DAILY",
      basic: 500,
      hra: 0,
      conveyance: 0,
      attendance: attendance({ 1: "PAID_LEAVE", 2: "PAID_LEAVE", 3: "ABSENT", 4: "ABSENT", 5: "ABSENT", 7: "ABSENT", 8: "ABSENT" }),
    });
    expect(r.presentDays).toBe(20);
    expect(r.payableDays).toBe(22);
    expect(r.basic).toBe(11000);
    expect(r.leaveDeduction).toBe(0);
    expect(r.netSalary).toBe(11000);
  });
});

describe("calculatePayroll - deductions", () => {
  it("advance recovered in full when no installment set", () => {
    const r = calculatePayroll({ ...base, advanceOutstanding: 5000 });
    expect(r.advanceDeduction).toBe(5000);
    expect(r.netSalary).toBe(21000);
  });

  it("advance recovery never makes net negative", () => {
    const r = calculatePayroll({ ...base, advanceOutstanding: 50000 });
    expect(r.advanceDeduction).toBe(26000);
    expect(r.netSalary).toBe(0);
  });

  it("loan recovered by installment, capped at outstanding", () => {
    expect(calculatePayroll({ ...base, loanOutstanding: 5000, loanInstallment: 2000 }).loanDeduction).toBe(2000);
    expect(calculatePayroll({ ...base, loanOutstanding: 1500, loanInstallment: 2000 }).loanDeduction).toBe(1500);
  });

  it("other deduction, loan and advance together", () => {
    const r = calculatePayroll({ ...base, otherDeduction: 500, loanOutstanding: 10000, loanInstallment: 1000, advanceOutstanding: 2000, advanceRecoveryCap: 1000 });
    expect(r.otherDeduction).toBe(500);
    expect(r.loanDeduction).toBe(1000);
    expect(r.advanceDeduction).toBe(1000);
    expect(r.totalDeductions).toBe(2500);
    expect(r.netSalary).toBe(23500);
  });

  it("manual override of advance deduction is respected but capped", () => {
    expect(calculatePayroll({ ...base, advanceOutstanding: 3000, advanceDeductionOverride: 0 }).advanceDeduction).toBe(0);
    expect(calculatePayroll({ ...base, advanceOutstanding: 3000, advanceDeductionOverride: 9999 }).advanceDeduction).toBe(3000);
  });
});

describe("payment status and ledger balance", () => {
  it("payStatus", () => {
    expect(payStatus(1000, 0)).toBe("UNPAID");
    expect(payStatus(1000, 400)).toBe("PARTIAL");
    expect(payStatus(1000, 1000)).toBe("PAID");
  });
  it("running balance: credit earned minus debit paid", () => {
    const rows = runningBalance([
      { debit: 5000, credit: 0 },
      { debit: 0, credit: 20000 },
      { debit: 15000, credit: 0 },
    ]);
    expect(rows.map((r) => r.balance)).toEqual([-5000, 15000, 0]);
  });
});

import { describe, it, expect } from "vitest";
import { calculatePayroll, PayrollInput, AttStatus } from "@/lib/payroll-calc";
import { resolveRules, rulesNote } from "@/lib/shifts";
import { openItems } from "@/lib/services/payroll";
import { slipFormula } from "@/lib/slip-formula";

// December 2026: 31 days. Sundays 6,13,20,27; Saturdays 5,12,19,26
const D = (d: number) => new Date(Date.UTC(2026, 11, d));
const att = (skip: number[], status: Record<number, AttStatus> = {}, ot: Record<number, number> = {}) => {
  const rows = [];
  for (let d = 1; d <= 31; d++) if (!skip.includes(d) || status[d]) rows.push({ date: D(d), status: status[d] ?? ("PRESENT" as AttStatus), otHours: ot[d] ?? 0 });
  return rows;
};
const SUN = [6, 13, 20, 27], SAT = [5, 12, 19, 26];
const base: PayrollInput = {
  year: 2026, month: 12, salaryType: "MONTHLY", basic: 26000, hra: 0, conveyance: 0, otherAllowance: 0, otRatePerHour: 0,
  joiningDate: D(1), weeklyOffDay: 0, holidays: [], attendance: att(SUN),
};

describe("shift rules in payroll", () => {
  it("two weekly offs (Sat + Sun) are both paid for monthly staff", () => {
    const r = calculatePayroll({ ...base, weeklyOffDays: [0, 6], attendance: att([...SUN, ...SAT]) });
    expect(r.weeklyOffs).toBe(8);
    expect(r.payableDays).toBe(31);
    expect(r.netSalary).toBe(26000);
  });

  it("without the Saturday rule, unmarked Saturdays count as absent", () => {
    const r = calculatePayroll({ ...base, attendance: att([...SUN, ...SAT]) });
    expect(r.absentDays).toBe(4);
  });

  it("26-day basis: per day = fixed / 26, capped at fixed salary", () => {
    const r = calculatePayroll({ ...base, salaryDivisor: 26, attendance: att(SUN, { 2: "ABSENT", 3: "ABSENT" }) });
    expect(r.leaveDeduction).toBe(2000); // 26000 / 26 x 2
    expect(r.salaryDivisor).toBe(26);
    const all = calculatePayroll({ ...base, salaryDivisor: 26, attendance: [] });
    expect(all.leaveDeduction).toBe(26000);
    expect(all.netSalary).toBe(0);
  });

  it("OT rate uses work hours and multiplier", () => {
    const r = calculatePayroll({ ...base, salaryDivisor: 26, workHours: 10, otMultiplier: 2, attendance: att(SUN, {}, { 2: 3 }) });
    expect(r.otRate).toBe(200); // 26000/26 = 1000 per day / 10 h = 100 x 2
    expect(r.otAmount).toBe(600);
  });

  it("staff's own OT rate is multiplied too", () => {
    const r = calculatePayroll({ ...base, otRatePerHour: 50, otMultiplier: 1.5, attendance: att(SUN, {}, { 2: 2 }) });
    expect(r.otRate).toBe(75);
  });

  it("daily wage paid for weekly off only when the shift says so", () => {
    const d = { ...base, salaryType: "DAILY" as const, basic: 500 };
    expect(calculatePayroll(d).payableDays).toBe(27);
    expect(calculatePayroll({ ...d, dailyPaidWeeklyOff: true }).payableDays).toBe(31);
    expect(calculatePayroll({ ...d, dailyPaidWeeklyOff: true }).basic).toBe(15500);
  });

  it("late in / early out cut is a deduction and never makes net negative", () => {
    const r = calculatePayroll({ ...base, lateDeduction: 300 });
    expect(r.lateDeduction).toBe(300);
    expect(r.netSalary).toBe(25700);
    // no attendance: only the 4 paid Sundays earn (26000/31 x 4 = 3354.84); a bigger cut is capped there
    const big = calculatePayroll({ ...base, attendance: [], lateDeduction: 5000 });
    expect(big.lateDeduction).toBe(3354.84);
    expect(big.netSalary).toBe(0);
  });

  it("formula shows rules, fixed basis and late cut", () => {
    const r = calculatePayroll({ ...base, salaryDivisor: 26, lateDeduction: 100, attendance: att(SUN, { 2: "ABSENT" }) });
    const lines = slipFormula({ salaryType: "MONTHLY", ...r, rulesNote: "General 09:00-18:00" });
    expect(lines[0]).toBe("Rules: General 09:00-18:00");
    expect(lines.some((l) => l.includes("26 days (fixed basis)"))).toBe(true);
    expect(lines.some((l) => l.includes("Late/early 100.00"))).toBe(true);
  });
});

describe("resolveRules", () => {
  const sh = (name: string, offs: number[]) => ({ id: name, name, startTime: "09:00", endTime: "18:00", workHours: 8, weeklyOffs: offs, otMultiplier: 1.5, salaryDivisor: 0, dailyPaidWeeklyOff: false, dailyPaidHolidays: false });
  it("staff shift > group > contractor > default > company", () => {
    expect(resolveRules({ shift: sh("A", [1]), group: { shift: sh("G", [2]) } }, 0).shiftName).toBe("A");
    expect(resolveRules({ group: { shift: sh("G", [2]) }, contractor: { shift: sh("C", [3]) } }, 0).shiftName).toBe("G");
    expect(resolveRules({ contractor: { shift: sh("C", [3]) } }, 0, sh("D", [4])).source).toBe("Contractor");
    expect(resolveRules({}, 0, sh("D", [4])).weeklyOffs).toEqual([4]);
    const c = resolveRules({}, 5);
    expect(c.source).toBe("Company");
    expect(c.weeklyOffs).toEqual([5]);
  });
  it("note text", () => {
    expect(rulesNote(resolveRules({ shift: sh("Night", [0, 6]) }, 0), "MONTHLY")).toBe("Night 09:00-18:00 | W.Off Sun+Sat | 8h/day | OT x1.5");
  });
});

describe("loan installments only from open loans", () => {
  const L = (amount: number, d: number) => ({ amount, date: D(d), createdAt: D(d) });
  it("a fully repaid old loan is not counted", () => {
    const open = openItems([L(10000, 1), L(20000, 10)], 10000);
    expect(open.map((x) => x.amount)).toEqual([20000]);
  });
  it("partly repaid loan stays open", () => {
    expect(openItems([L(10000, 1), L(20000, 10)], 4000).length).toBe(2);
    expect(openItems([L(10000, 1)], 10000).length).toBe(0);
  });
});

// Pure payroll calculation engine (no database). Fully unit-tested in tests/payroll-calc.test.ts.
import { round2, daysInMonth, monthStart, monthEnd, eachDay, ymd } from "./util";

export type AttStatus = "PRESENT" | "ABSENT" | "HALF_DAY" | "WEEKLY_OFF" | "HOLIDAY" | "PAID_LEAVE" | "UNPAID_LEAVE";

export interface PayrollInput {
  year: number;
  month: number;
  salaryType: "MONTHLY" | "DAILY";
  basic: number; // monthly basic, or daily rate for DAILY staff
  hra: number;
  conveyance: number;
  otherAllowance: number;
  otRatePerHour: number; // 0 = auto
  joiningDate: Date;
  leavingDate?: Date | null;
  weeklyOffDay: number; // 0=Sun (used when weeklyOffDays is not given)
  // Shift rules (all optional; defaults keep the plain company rules)
  weeklyOffDays?: number[]; // several weekly offs, [] = none
  workHours?: number; // hours per day for auto OT rate (default 8)
  otMultiplier?: number; // OT rate multiplier (default 1)
  salaryDivisor?: number; // per-day basis for MONTHLY staff, 0 = days in month
  dailyPaidWeeklyOff?: boolean; // DAILY staff paid for weekly off
  dailyPaidHolidays?: boolean; // DAILY staff paid for holidays
  holidays: Date[];
  attendance: { date: Date; status: AttStatus; otHours: number }[];
  bonus?: number;
  otherDeduction?: number;
  lateDeduction?: number; // late in / early out cut (amount)
  lateHours?: number; // late in / early out HOURS: cut = hours x (basic per day / work hours), added to lateDeduction
  payableDaysOverride?: number | null; // working days typed in the salary sheet (instead of attendance)
  otHoursOverride?: number | null; // OT hours typed in the salary sheet (instead of attendance)
  roundRupee?: boolean; // round salary amount, OT, late cut to whole rupees
  advanceOutstanding?: number;
  advanceRecoveryCap?: number | null; // null/undefined = recover full outstanding
  loanOutstanding?: number;
  loanInstallment?: number; // 0 = full outstanding
  advanceDeductionOverride?: number | null;
  loanDeductionOverride?: number | null;
}

export interface PayrollResult {
  daysInMonth: number;
  salaryDivisor: number;
  presentDays: number;
  halfDays: number;
  weeklyOffs: number;
  holidays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  payableDays: number;
  otHours: number;
  basic: number;
  hra: number;
  conveyance: number;
  otherAllowance: number;
  otRate: number;
  otAmount: number;
  bonus: number;
  grossEarnings: number;
  leaveDeduction: number;
  advanceDeduction: number;
  loanDeduction: number;
  otherDeduction: number;
  lateDeduction: number;
  totalDeductions: number;
  netSalary: number;
}

/**
 * Rules
 * - Each calendar day is classified from attendance. A day with no attendance record is
 *   Weekly Off / Holiday if it falls on one, otherwise it counts as Absent.
 * - Days before joining or after leaving count as Absent (not employed).
 * - MONTHLY staff: weekly offs, holidays and paid leave are paid. Earnings show the full
 *   monthly amounts; "leave deduction" = (fixed monthly earnings / days in month) x unpaid days.
 * - DAILY staff: only Present, Half Day (0.5) and Paid Leave are paid. Basic = daily rate x
 *   payable days; allowances are prorated; no separate leave deduction.
 * - OT amount = OT hours x OT rate. OT rate = (staff OT rate, or basic per day / work hours) x OT multiplier.
 * - Shift rules can change weekly offs, work hours, OT multiplier, per-day basis (e.g. 26 days)
 *   and whether daily-wage staff are paid for weekly offs / holidays.
 * - Salary sheet mode: working days / OT hours can be typed instead of attendance; late in / early out
 *   hours are cut at basic per day / work hours. roundRupee rounds these amounts to whole rupees.
 * - Recoveries never make net salary negative: loan first, then advance, capped at what is left.
 */
export function calculatePayroll(inp: PayrollInput): PayrollResult {
  const dim = daysInMonth(inp.year, inp.month);
  const from = monthStart(inp.year, inp.month);
  const to = monthEnd(inp.year, inp.month);
  const attMap = new Map(inp.attendance.map((a) => [ymd(a.date), a]));
  const holidaySet = new Set(inp.holidays.map(ymd));
  const join = inp.joiningDate.getTime();
  const leave = inp.leavingDate ? inp.leavingDate.getTime() : Infinity;
  const daily = inp.salaryType === "DAILY";
  const offDays = new Set(inp.weeklyOffDays ?? [inp.weeklyOffDay]);
  const divisor = inp.salaryDivisor && inp.salaryDivisor > 0 ? inp.salaryDivisor : dim;
  const workHours = inp.workHours && inp.workHours > 0 ? inp.workHours : 8;
  const otMult = inp.otMultiplier && inp.otMultiplier > 0 ? inp.otMultiplier : 1;
  const rr = (n: number) => (inp.roundRupee ? Math.round(n + Number.EPSILON) : round2(n));

  let present = 0, half = 0, wo = 0, hol = 0, pl = 0, ul = 0, absent = 0, ot = 0;
  for (const d of eachDay(from, to)) {
    if (d.getTime() < join || d.getTime() > leave) {
      absent += 1;
      continue;
    }
    const rec = attMap.get(ymd(d));
    let status: AttStatus;
    if (rec) {
      status = rec.status;
      ot += rec.otHours || 0;
    } else if (offDays.has(d.getUTCDay())) status = "WEEKLY_OFF";
    else if (holidaySet.has(ymd(d))) status = "HOLIDAY";
    else status = "ABSENT";
    switch (status) {
      case "PRESENT": present += 1; break;
      case "HALF_DAY": half += 1; break;
      case "WEEKLY_OFF": wo += 1; break;
      case "HOLIDAY": hol += 1; break;
      case "PAID_LEAVE": pl += 1; break;
      case "UNPAID_LEAVE": ul += 1; break;
      default: absent += 1;
    }
  }
  const sheetDays = inp.payableDaysOverride != null && inp.payableDaysOverride >= 0;
  if (sheetDays) {
    // working days typed in the salary sheet replace the attendance count
    const wd = Math.min(Number(inp.payableDaysOverride), dim);
    present = wd; half = 0; wo = 0; hol = 0; pl = 0; ul = 0; absent = round2(dim - wd);
  }
  if (inp.otHoursOverride != null && inp.otHoursOverride >= 0) ot = Number(inp.otHoursOverride);
  const presentDays = present + half * 0.5;
  const absentDays = absent + half * 0.5;
  const payableDays = sheetDays ? present : daily ? presentDays + pl + (inp.dailyPaidWeeklyOff ? wo : 0) + (inp.dailyPaidHolidays ? hol : 0) : presentDays + wo + hol + pl;
  const unpaidDays = dim - payableDays;

  // hourly rate: staff's own OT rate, else basic per day / work hours; then x OT multiplier
  const perDayBasic = daily ? inp.basic : inp.basic / divisor;
  const baseRate = inp.otRatePerHour > 0 ? inp.otRatePerHour : perDayBasic / workHours;
  const otRate = round2(baseRate * otMult);
  const otHours = round2(ot);
  const otAmount = rr(otHours * otRate);
  const lateHours = round2(Math.max(inp.lateHours || 0, 0));
  const lateFromHours = lateHours ? rr(lateHours * (perDayBasic / workHours)) : 0;
  const bonus = round2(inp.bonus || 0);

  let basic: number, hra: number, conveyance: number, otherAllowance: number, leaveDeduction: number;
  if (daily) {
    const f = payableDays / dim;
    basic = rr(inp.basic * payableDays);
    hra = round2(inp.hra * f);
    conveyance = round2(inp.conveyance * f);
    otherAllowance = round2(inp.otherAllowance * f);
    leaveDeduction = 0;
  } else {
    basic = round2(inp.basic);
    hra = round2(inp.hra);
    conveyance = round2(inp.conveyance);
    otherAllowance = round2(inp.otherAllowance);
    const fixed = basic + hra + conveyance + otherAllowance;
    leaveDeduction = rr(Math.min(fixed, (fixed / divisor) * unpaidDays));
  }
  const grossEarnings = round2(basic + hra + conveyance + otherAllowance + otAmount + bonus);

  let available = round2(grossEarnings - leaveDeduction);
  const otherDeduction = round2(Math.min(Math.max(inp.otherDeduction || 0, 0), Math.max(available, 0)));
  available = round2(available - otherDeduction);
  const lateDeduction = round2(Math.min(Math.max(inp.lateDeduction || 0, 0) + lateFromHours, Math.max(available, 0)));
  available = round2(available - lateDeduction);

  const loanOut = Math.max(inp.loanOutstanding || 0, 0);
  let loanWanted = inp.loanDeductionOverride ?? (inp.loanInstallment && inp.loanInstallment > 0 ? inp.loanInstallment : loanOut);
  loanWanted = Math.min(Math.max(loanWanted, 0), loanOut);
  const loanDeduction = round2(Math.max(Math.min(loanWanted, available), 0));
  available = round2(available - loanDeduction);

  const advOut = Math.max(inp.advanceOutstanding || 0, 0);
  let advWanted = inp.advanceDeductionOverride ?? (inp.advanceRecoveryCap != null && inp.advanceRecoveryCap > 0 ? inp.advanceRecoveryCap : advOut);
  advWanted = Math.min(Math.max(advWanted, 0), advOut);
  const advanceDeduction = round2(Math.max(Math.min(advWanted, available), 0));

  const totalDeductions = round2(leaveDeduction + otherDeduction + lateDeduction + loanDeduction + advanceDeduction);
  const netSalary = round2(grossEarnings - totalDeductions);

  return {
    daysInMonth: dim,
    salaryDivisor: inp.salaryDivisor && inp.salaryDivisor > 0 ? inp.salaryDivisor : 0,
    presentDays,
    halfDays: half,
    weeklyOffs: wo,
    holidays: hol,
    paidLeaveDays: pl,
    unpaidLeaveDays: ul,
    absentDays,
    payableDays,
    otHours,
    basic,
    hra,
    conveyance,
    otherAllowance,
    otRate,
    otAmount,
    bonus,
    grossEarnings,
    leaveDeduction,
    advanceDeduction,
    loanDeduction,
    otherDeduction,
    lateDeduction,
    totalDeductions,
    netSalary,
  };
}

/** Payment status from net and paid amounts */
export function payStatus(net: number, paid: number): "UNPAID" | "PARTIAL" | "PAID" {
  if (paid <= 0) return "UNPAID";
  if (round2(paid) >= round2(net)) return "PAID";
  return "PARTIAL";
}

/** Running balance for ledger rows (credit = earned by staff, debit = paid/given). Positive = payable to staff. */
export function runningBalance<T extends { debit: number; credit: number }>(rows: T[], opening = 0) {
  let bal = opening;
  return rows.map((r) => {
    bal = round2(bal + r.credit - r.debit);
    return { ...r, balance: bal };
  });
}

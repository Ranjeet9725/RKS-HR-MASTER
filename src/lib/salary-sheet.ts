// Salary-sheet figures, in the same way as the company's paper / Google salary sheet:
//   Salary Amt   = Salary / Month Day x Working Day
//   Less Amount  = late in / early out hours x (Salary / Month Day / Duty Hours)  (+ any direct cut)
//   Total salary = Salary Amt + Addi - Less Amount - Advance (- other cut)
//   Payable      = Total salary + Over Time Amount
//   Tally Entry  = Salary Amt + Addi - Less Amount + Over Time Amount  (= Payable + Advance)
import { num, round2 } from "./util";

type SlipLike = {
  grossEarnings: unknown; otAmount: unknown; bonus: unknown; leaveDeduction: unknown; advanceDeduction: unknown; loanDeduction: unknown;
  lateDeduction: unknown; otherDeduction: unknown; netSalary: unknown; payableDays: unknown; otHours: unknown; salaryDivisor: unknown; daysInMonth: unknown;
};

export function sheetFigures(p: SlipLike) {
  const salaryAmt = round2(num(p.grossEarnings) - num(p.otAmount) - num(p.bonus) - num(p.leaveDeduction));
  const addi = num(p.bonus);
  const lessAmt = num(p.lateDeduction);
  const other = num(p.otherDeduction);
  const advance = round2(num(p.advanceDeduction) + num(p.loanDeduction));
  const total = round2(salaryAmt + addi - lessAmt - other - advance);
  const otAmt = num(p.otAmount);
  return {
    monthDay: num(p.salaryDivisor) || num(p.daysInMonth),
    working: num(p.payableDays),
    salaryAmt,
    addi,
    lessAmt,
    other,
    advance,
    total,
    ot: num(p.otHours),
    otAmt,
    payable: num(p.netSalary),
    tallyAmt: round2(salaryAmt + addi - lessAmt - other + otAmt),
  };
}

/** "Off" / "On" from the weekly offs, unless the sheet has its own text (e.g. "Sunday on", "10 hours"). */
export function sundayText(note: string | null | undefined, weeklyOffs: number[]) {
  return note?.trim() || (weeklyOffs.includes(0) ? "Off" : "On");
}

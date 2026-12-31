// Human-readable "how this salary was calculated" lines. Shared by the salary slip PDF and the payroll screen.
export interface SlipNumbers {
  salaryType: string;
  daysInMonth: number;
  payableDays: number;
  basic: number;
  hra: number;
  conveyance: number;
  otherAllowance: number;
  otHours: number;
  otRate: number;
  otAmount: number;
  bonus: number;
  grossEarnings: number;
  leaveDeduction: number;
  advanceDeduction: number;
  loanDeduction: number;
  otherDeduction: number;
  lateDeduction?: number;
  totalDeductions: number;
  netSalary: number;
  salaryDivisor?: number; // 0/undefined = days in month
  rulesNote?: string | null;
}

const f = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const d = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function slipFormula(s: SlipNumbers): string[] {
  const lines: string[] = [];
  if (s.rulesNote) lines.push(`Rules: ${s.rulesNote}`);
  const div = s.salaryDivisor && s.salaryDivisor > 0 ? s.salaryDivisor : s.daysInMonth;
  const divLabel = div === s.daysInMonth ? `${div} days` : `${div} days (fixed basis)`;
  if (s.salaryType === "DAILY") {
    const rate = s.payableDays > 0 ? s.basic / s.payableDays : 0;
    lines.push(`Basic = Daily rate ${f(rate)} x Payable days ${d(s.payableDays)} = ${f(s.basic)}`);
    if (s.hra + s.conveyance + s.otherAllowance > 0)
      lines.push(`Allowances = Monthly allowance x ${d(s.payableDays)} / ${s.daysInMonth} days = ${f(s.hra + s.conveyance + s.otherAllowance)}`);
    lines.push(`Payable days = Present + Half days x 0.5 + Paid leave${s.rulesNote?.includes("W.Off paid") ? " + Weekly off" : ""}${s.rulesNote?.includes("Holiday paid") ? " + Holidays" : ""}`);
  } else {
    const fixed = s.basic + s.hra + s.conveyance + s.otherAllowance;
    const unpaid = s.daysInMonth - s.payableDays;
    lines.push(`Fixed monthly = Basic ${f(s.basic)} + HRA ${f(s.hra)} + Conveyance ${f(s.conveyance)} + Other ${f(s.otherAllowance)} = ${f(fixed)}`);
    lines.push(`Per day = ${f(fixed)} / ${divLabel} = ${f(fixed / div)}`);
    lines.push(`Unpaid days = ${s.daysInMonth} days - ${d(s.payableDays)} payable days = ${d(unpaid)}`);
    lines.push(`Leave deduction = ${f(fixed / div)} x ${d(unpaid)} = ${f(s.leaveDeduction)}${s.leaveDeduction >= fixed && unpaid > 0 ? " (capped at fixed monthly)" : ""}`);
    lines.push(`Payable days = Present + Half days x 0.5 + Weekly off + Holidays + Paid leave`);
  }
  if (s.otHours > 0) lines.push(`OT = ${d(s.otHours)} hours x Rate ${f(s.otRate)} = ${f(s.otAmount)}`);
  lines.push(`Gross = Earnings ${f(s.grossEarnings - s.otAmount - s.bonus)} + OT ${f(s.otAmount)} + Bonus ${f(s.bonus)} = ${f(s.grossEarnings)}`);
  lines.push(
    `Deductions = Leave ${f(s.leaveDeduction)} + Advance ${f(s.advanceDeduction)} + Loan ${f(s.loanDeduction)} + Other ${f(s.otherDeduction)}${s.lateDeduction ? ` + Late/early ${f(s.lateDeduction)}` : ""} = ${f(s.totalDeductions)}`,
  );
  lines.push(`Net salary = Gross ${f(s.grossEarnings)} - Deductions ${f(s.totalDeductions)} = ${f(s.netSalary)}`);
  return lines;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function two(n: number) {
  return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
}
function three(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return (h ? ONES[h] + " Hundred" + (r ? " " : "") : "") + (r ? two(r) : "");
}
/** Indian numbering: 1,23,45,678.50 -> "One Crore Twenty Three Lakh ... Rupees and Fifty Paise Only" */
export function amountInWords(amount: number) {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  if (rupees === 0 && paise === 0) return "Zero Rupees Only";
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10000000);
  const lakh = Math.floor((rupees % 10000000) / 100000);
  const thousand = Math.floor((rupees % 100000) / 1000);
  const rest = rupees % 1000;
  if (crore) parts.push(three(crore) + " Crore");
  if (lakh) parts.push(two(lakh) + " Lakh");
  if (thousand) parts.push(two(thousand) + " Thousand");
  if (rest) parts.push(three(rest));
  let s = (parts.join(" ") || "Zero") + " Rupees";
  if (paise) s += " and " + two(paise) + " Paise";
  return s + " Only";
}

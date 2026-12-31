"use client";
import { slipFormula, SlipNumbers } from "@/lib/slip-formula";

const toNums = (s: Record<string, unknown>): SlipNumbers => {
  const n = (k: string) => Number(s[k] ?? 0);
  return {
    salaryType: String(s.salaryType), daysInMonth: n("daysInMonth"), payableDays: n("payableDays"), basic: n("basic"), hra: n("hra"), conveyance: n("conveyance"),
    otherAllowance: n("otherAllowance"), otHours: n("otHours"), otRate: n("otRate"), otAmount: n("otAmount"), bonus: n("bonus"), grossEarnings: n("grossEarnings"),
    leaveDeduction: n("leaveDeduction"), advanceDeduction: n("advanceDeduction"), loanDeduction: n("loanDeduction"), otherDeduction: n("otherDeduction"),
    totalDeductions: n("totalDeductions"), netSalary: n("netSalary"), lateDeduction: n("lateDeduction"), salaryDivisor: n("salaryDivisor"),
    rulesNote: s.rulesNote ? String(s.rulesNote) : null,
  };
};

export function Formula({ s }: { s: Record<string, unknown> }) {
  return (
    <ul className="space-y-0.5 font-mono text-xs">
      {slipFormula(toNums(s)).map((l, i) => (
        <li key={i}>• {l}</li>
      ))}
    </ul>
  );
}


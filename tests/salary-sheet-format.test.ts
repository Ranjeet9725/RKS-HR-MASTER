// Checks the salary-sheet mode against sample rows worked out the same way as the company's paper salary sheet.
import { describe, expect, it } from "vitest";
import { calculatePayroll } from "../src/lib/payroll-calc";
import { sheetFigures } from "../src/lib/salary-sheet";

// Nov 2026 has 30 days = "Month Day" 30
function row(salary: number, working: number, duty: number, opts: { less?: number; ot?: number; addi?: number; advance?: number } = {}) {
  const r = calculatePayroll({
    year: 2026, month: 11, salaryType: "MONTHLY", basic: salary, hra: 0, conveyance: 0, otherAllowance: 0, otRatePerHour: 0,
    joiningDate: new Date(Date.UTC(2020, 0, 1)), weeklyOffDay: 0, weeklyOffDays: [0], workHours: duty, holidays: [], attendance: [],
    payableDaysOverride: working, lateHours: opts.less ?? 0, otHoursOverride: opts.ot ?? 0, bonus: opts.addi ?? 0,
    advanceOutstanding: opts.advance ?? 0, advanceDeductionOverride: opts.advance ?? null, roundRupee: true,
  });
  return sheetFigures(r);
}

describe("salary sheet format (matches the paper / Google sheet)", () => {
  it("Staff A: 12500, 27 days, less 10 h, advance 5000", () => {
    const f = row(12500, 27, 10, { less: 10, advance: 5000 });
    expect(f).toMatchObject({ monthDay: 30, working: 27, salaryAmt: 11250, lessAmt: 417, advance: 5000, total: 5833, otAmt: 0, payable: 5833, tallyAmt: 10833 });
  });
  it("Staff B: 15050, 30 days, less 5 h, advance 8000, OT 20 h", () => {
    const f = row(15050, 30, 10, { less: 5, advance: 8000, ot: 20 });
    expect(f).toMatchObject({ salaryAmt: 15050, lessAmt: 251, total: 6799, otAmt: 1003, payable: 7802, tallyAmt: 15802 });
  });
  it("Staff C: own duty hours 9 changes the hourly rate", () => {
    const f = row(14300, 27, 9, { less: 9, advance: 5085, ot: 9 });
    expect(f).toMatchObject({ salaryAmt: 12870, lessAmt: 477, total: 7308, otAmt: 477, payable: 7785 });
  });
  it("Staff D: rupee rounding like the sheet", () => {
    const f = row(10750, 29, 10, { less: 10, advance: 5143, ot: 10 });
    expect(f).toMatchObject({ salaryAmt: 10392, lessAmt: 358, total: 4891, otAmt: 358, payable: 5249 });
  });
  it("Staff E: 12 h duty, Addi 3626, OT 12 h", () => {
    const f = row(28100, 24, 12, { addi: 3626, ot: 12 });
    expect(f).toMatchObject({ salaryAmt: 22480, addi: 3626, total: 26106, otAmt: 937, payable: 27043 });
  });
  it("advance can never make payable negative", () => {
    const f = row(10000, 5, 10, { advance: 9000 });
    expect(f.payable).toBe(0);
    expect(f.advance).toBe(1667);
  });
});

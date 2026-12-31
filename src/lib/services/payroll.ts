import { Prisma } from "@prisma/client";
import { shiftInclude, resolveRules, calcRules, rulesNote } from "../shifts";
import { prisma } from "../db";
import { calculatePayroll, payStatus, AttStatus } from "../payroll-calc";
import { HttpError, monthEnd, monthLabel, monthStart, num, parseDate, round2 } from "../util";

type Tx = Prisma.TransactionClient;

export async function outstandingFor(tx: Tx | typeof prisma, staffId: string, excludePayslipId?: string) {
  const [adv, rec] = await Promise.all([
    tx.staffAdvance.groupBy({ by: ["type"], where: { staffId }, _sum: { amount: true } }),
    tx.payslip.aggregate({
      where: { staffId, ...(excludePayslipId ? { id: { not: excludePayslipId } } : {}) },
      _sum: { advanceDeduction: true, loanDeduction: true },
    }),
  ]);
  const given = (t: string) => num(adv.find((a) => a.type === t)?._sum.amount);
  return {
    advance: round2(given("ADVANCE") - num(rec._sum.advanceDeduction)),
    loan: round2(given("LOAN") - num(rec._sum.loanDeduction)),
  };
}

/** Monthly recovery caps from open advances/loans. 0 installment on any advance = recover in full. */
/** Advances/loans still open after past recoveries (oldest are treated as repaid first). */
export function openItems<T extends { amount: unknown; date: Date; createdAt: Date }>(rows: T[], recovered: number): T[] {
  let left = recovered;
  const open: T[] = [];
  for (const r of [...rows].sort((a, b) => a.date.getTime() - b.date.getTime() || a.createdAt.getTime() - b.createdAt.getTime())) {
    const amt = num(r.amount);
    if (left >= amt - 0.005) left = round2(left - amt);
    else {
      left = 0;
      open.push(r);
    }
  }
  return open;
}

async function recoveryCaps(tx: Tx | typeof prisma, staffId: string) {
  const [rows, rec] = await Promise.all([
    tx.staffAdvance.findMany({ where: { staffId } }),
    tx.payslip.aggregate({ where: { staffId }, _sum: { advanceDeduction: true, loanDeduction: true } }),
  ]);
  // only advances / loans that are not fully repaid count; a finished loan's installment must not add to a new one
  const adv = openItems(rows.filter((r) => r.type === "ADVANCE"), num(rec._sum.advanceDeduction));
  const loan = openItems(rows.filter((r) => r.type === "LOAN"), num(rec._sum.loanDeduction));
  const advCap = adv.some((r) => num(r.installment) <= 0) ? null : adv.reduce((s, r) => s + num(r.installment), 0);
  const loanInst = loan.some((r) => num(r.installment) <= 0) ? 0 : loan.reduce((s, r) => s + num(r.installment), 0);
  return { advCap, loanInst };
}

export interface GenerateOptions {
  companyId: string;
  staffId: string;
  year: number;
  month: number;
  bonus?: number;
  otherDeduction?: number;
  lateDeduction?: number;
  lateNote?: string;
  advanceDeductionOverride?: number | null;
  loanDeductionOverride?: number | null;
  remarks?: string;
  userId?: string;
}

export async function computeForStaff(tx: Tx | typeof prisma, o: GenerateOptions) {
  const staff = await tx.staff.findFirst({ where: { id: o.staffId, companyId: o.companyId }, include: { company: true, ...shiftInclude } });
  if (!staff) throw new HttpError(404, "Staff not found");
  const rules = resolveRules(staff, staff.company.weeklyOff, await tx.shift.findFirst({ where: { companyId: o.companyId, isDefault: true } }));
  const from = monthStart(o.year, o.month);
  const to = monthEnd(o.year, o.month);
  if (staff.joiningDate > to) throw new HttpError(400, `${staff.name} joined after ${monthLabel(o.year, o.month)}`);
  if (staff.leavingDate && staff.leavingDate < from) throw new HttpError(400, `${staff.name} left before ${monthLabel(o.year, o.month)}`);
  const [att, hols, out, caps, adj] = await Promise.all([
    tx.attendance.findMany({ where: { staffId: staff.id, date: { gte: from, lte: to } } }),
    tx.holiday.findMany({ where: { companyId: o.companyId, date: { gte: from, lte: to } } }),
    outstandingFor(tx, staff.id),
    recoveryCaps(tx, staff.id),
    tx.payAdjustment.findUnique({ where: { staffId_year_month: { staffId: staff.id, year: o.year, month: o.month } } }),
  ]);
  return { staff, rules, ...calcFromData(staff, rules, { att, hols, out, caps, adj }, o) };
}

type CalcStaff = {
  salaryType: "MONTHLY" | "DAILY";
  basicSalary: unknown; hra: unknown; conveyance: unknown; otherAllowance: unknown; otRatePerHour: unknown;
  joiningDate: Date; leavingDate: Date | null;
  company: { weeklyOff: number; roundSalary: boolean };
};
type CalcData = {
  att: { date: Date; status: string; otHours: unknown }[];
  hols: { date: Date }[];
  out: { advance: number; loan: number };
  caps: { advCap: number | null; loanInst: number };
  adj: { addition: unknown; otherDeduction: unknown; lateDeduction: unknown; lateNote: string | null; remarks: string | null; lessHours: unknown; workingDays: unknown; otHours: unknown; advance: unknown; sundayNote: string | null } | null;
};

/** Pure part of the salary calculation (shared by single salary, bulk salary and the salary-sheet preview). */
export function calcFromData(staff: CalcStaff, rules: ReturnType<typeof resolveRules>, d: CalcData, o: Pick<GenerateOptions, "year" | "month" | "bonus" | "otherDeduction" | "lateDeduction" | "lateNote" | "remarks" | "advanceDeductionOverride" | "loanDeductionOverride">) {
  const { att, hols, out, caps, adj } = d;
  // values typed on the single-salary form win; otherwise the month's salary-sheet entries are used
  const bonus = o.bonus ?? num(adj?.addition);
  const otherDeduction = o.otherDeduction ?? num(adj?.otherDeduction);
  const lateDeduction = o.lateDeduction ?? num(adj?.lateDeduction);
  const lateNote = o.lateNote ?? adj?.lateNote ?? null;
  const remarks = o.remarks ?? adj?.remarks ?? undefined;
  const lessHours = num(adj?.lessHours);
  // advance / kharchi typed in the salary sheet: what is not in the advance register yet is recorded as a new advance
  const sheetAdvance = o.advanceDeductionOverride == null && adj?.advance != null ? num(adj.advance) : null;
  const kharchiExtra = sheetAdvance != null ? round2(Math.max(sheetAdvance - out.advance, 0)) : 0;
  const result = calculatePayroll({
    year: o.year,
    month: o.month,
    salaryType: staff.salaryType,
    basic: num(staff.basicSalary),
    hra: num(staff.hra),
    conveyance: num(staff.conveyance),
    otherAllowance: num(staff.otherAllowance),
    otRatePerHour: num(staff.otRatePerHour),
    joiningDate: staff.joiningDate,
    leavingDate: staff.leavingDate,
    weeklyOffDay: staff.company.weeklyOff,
    ...calcRules(rules),
    holidays: hols.map((h) => h.date),
    attendance: att.map((a) => ({ date: a.date, status: a.status as AttStatus, otHours: num(a.otHours) })),
    bonus,
    otherDeduction,
    lateDeduction,
    lateHours: lessHours,
    payableDaysOverride: adj?.workingDays != null ? num(adj.workingDays) : null,
    otHoursOverride: adj?.otHours != null ? num(adj.otHours) : null,
    roundRupee: staff.company.roundSalary,
    advanceOutstanding: round2(out.advance + kharchiExtra),
    advanceRecoveryCap: caps.advCap,
    loanOutstanding: out.loan,
    loanInstallment: caps.loanInst,
    advanceDeductionOverride: o.advanceDeductionOverride ?? sheetAdvance,
    loanDeductionOverride: o.loanDeductionOverride,
  });
  const sheet = {
    lessHours,
    sundayNote: adj?.sundayNote || null,
    sheetDays: adj?.workingDays != null,
  };
  const note = lateNote || (lessHours ? `${lessHours} h less (in / out time)` : null);
  return { result: { ...result, rulesNote: rulesNote(rules, staff.salaryType) }, lateNote: note, remarks, sheet, kharchiExtra };
}

/** Salary-sheet preview for many staff at once (few queries, so it stays quick for 500+ staff). */
export async function sheetPreview(companyId: string, year: number, month: number, staffIds: string[]) {
  const from = monthStart(year, month), to = monthEnd(year, month);
  const [staff, defShift, att, hols, advRows, recs, adjs] = await Promise.all([
    prisma.staff.findMany({ where: { companyId, id: { in: staffIds } }, include: { company: true, ...shiftInclude } }),
    prisma.shift.findFirst({ where: { companyId, isDefault: true } }),
    prisma.attendance.findMany({ where: { companyId, staffId: { in: staffIds }, date: { gte: from, lte: to } } }),
    prisma.holiday.findMany({ where: { companyId, date: { gte: from, lte: to } } }),
    prisma.staffAdvance.findMany({ where: { companyId, staffId: { in: staffIds } } }),
    prisma.payslip.groupBy({ by: ["staffId"], where: { companyId, staffId: { in: staffIds } }, _sum: { advanceDeduction: true, loanDeduction: true } }),
    prisma.payAdjustment.findMany({ where: { companyId, year, month, staffId: { in: staffIds } } }),
  ]);
  const out = new Map<string, ReturnType<typeof calcFromData> & { rules: ReturnType<typeof resolveRules> }>();
  for (const s of staff) {
    const rules = resolveRules(s, s.company.weeklyOff, defShift);
    const rows = advRows.filter((r) => r.staffId === s.id);
    const rec = recs.find((r) => r.staffId === s.id)?._sum;
    const recAdv = num(rec?.advanceDeduction), recLoan = num(rec?.loanDeduction);
    const given = (t: string) => rows.filter((r) => r.type === t).reduce((a, r) => a + num(r.amount), 0);
    const adv = openItems(rows.filter((r) => r.type === "ADVANCE"), recAdv);
    const loan = openItems(rows.filter((r) => r.type === "LOAN"), recLoan);
    const caps = {
      advCap: adv.some((r) => num(r.installment) <= 0) ? null : adv.reduce((a, r) => a + num(r.installment), 0),
      loanInst: loan.some((r) => num(r.installment) <= 0) ? 0 : loan.reduce((a, r) => a + num(r.installment), 0),
    };
    const calc = calcFromData(s, rules, {
      att: att.filter((a) => a.staffId === s.id),
      hols,
      out: { advance: round2(given("ADVANCE") - recAdv), loan: round2(given("LOAN") - recLoan) },
      caps,
      adj: adjs.find((a) => a.staffId === s.id) ?? null,
    }, { year, month });
    out.set(s.id, { ...calc, rules });
  }
  return out;
}

/** Generates one payslip. Throws 409 if salary for this staff + month already exists. */
export async function generatePayslip(o: GenerateOptions) {
  return prisma.$transaction(async (tx) => {
    const dup = await tx.payslip.findUnique({ where: { staffId_year_month: { staffId: o.staffId, year: o.year, month: o.month } } });
    if (dup) {
      const s = await tx.staff.findUnique({ where: { id: o.staffId } });
      throw new HttpError(409, `Salary for ${s?.name ?? "this staff"} for ${monthLabel(o.year, o.month)} is already generated`);
    }
    const { staff, result: r, lateNote, remarks, sheet, kharchiExtra } = await computeForStaff(tx, o);
    if (kharchiExtra > 0) {
      // kharchi / advance written only in the salary sheet: put it in the advance register so ledger and recovery stay right
      const adv = await tx.staffAdvance.create({
        data: { companyId: o.companyId, staffId: staff.id, type: "ADVANCE", date: monthEnd(o.year, o.month), amount: kharchiExtra, installment: 0, mode: "CASH", remarks: `Kharchi / advance from salary sheet ${monthLabel(o.year, o.month)}`, createdById: o.userId },
      });
      await tx.ledgerEntry.create({
        data: { companyId: o.companyId, staffId: staff.id, date: monthEnd(o.year, o.month), type: "ADVANCE", refType: "ADVANCE", refId: adv.id, narration: `Kharchi / advance (salary sheet ${monthLabel(o.year, o.month)})`, debit: kharchiExtra },
      });
    }
    const slip = await tx.payslip.create({
      data: {
        companyId: o.companyId,
        staffId: staff.id,
        year: o.year,
        month: o.month,
        salaryType: staff.salaryType,
        ...r,
        ...sheet,
        lateNote: lateNote || null,
        remarks,
        generatedById: o.userId,
      },
    });
    const earned = round2(r.grossEarnings - r.leaveDeduction - r.otherDeduction - r.lateDeduction);
    await tx.ledgerEntry.create({
      data: {
        companyId: o.companyId,
        staffId: staff.id,
        date: monthEnd(o.year, o.month),
        type: "SALARY",
        refType: "PAYSLIP",
        refId: slip.id,
        narration: `Salary ${monthLabel(o.year, o.month)} (gross ${r.grossEarnings}, leave ded. ${r.leaveDeduction}, other ded. ${r.otherDeduction}, late ded. ${r.lateDeduction})`,
        credit: earned,
      },
    });
    return slip;
  });
}

export async function bulkGenerate(companyId: string, year: number, month: number, userId?: string, staffIds?: string[]) {
  const from = monthStart(year, month);
  const to = monthEnd(year, month);
  const staff = await prisma.staff.findMany({
    where: {
      companyId,
      ...(staffIds?.length ? { id: { in: staffIds } } : {}),
      joiningDate: { lte: to },
      OR: [{ leavingDate: null }, { leavingDate: { gte: from } }],
      status: { not: "INACTIVE" },
    },
    orderBy: { staffCode: "asc" },
  });
  const created: { staffCode: string; name: string; net: number }[] = [];
  const skipped: { staffCode: string; name: string; reason: string }[] = [];
  for (const s of staff) {
    try {
      const slip = await generatePayslip({ companyId, staffId: s.id, year, month, userId });
      created.push({ staffCode: s.staffCode, name: s.name, net: num(slip.netSalary) });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      skipped.push({ staffCode: s.staffCode, name: s.name, reason: e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" ? "Already generated" : msg });
    }
  }
  return { created, skipped };
}

export async function deletePayslip(companyId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const slip = await tx.payslip.findFirst({ where: { id, companyId }, include: { payments: true } });
    if (!slip) throw new HttpError(404, "Payslip not found");
    if (slip.payments.length) throw new HttpError(400, "Payments are recorded on this salary. It cannot be deleted.");
    await tx.ledgerEntry.deleteMany({ where: { refType: "PAYSLIP", refId: id } });
    await tx.payslip.delete({ where: { id } });
    return slip;
  });
}

export async function recordPayment(companyId: string, payslipId: string, amount: number, date: string, mode: string, reference?: string, userId?: string) {
  amount = round2(amount);
  if (!(amount > 0)) throw new HttpError(400, "Amount must be more than 0");
  const d = parseDate(date);
  if (!d) throw new HttpError(400, "Invalid payment date");
  return prisma.$transaction(async (tx) => {
    const slip = await tx.payslip.findFirst({ where: { id: payslipId, companyId }, include: { staff: true } });
    if (!slip) throw new HttpError(404, "Payslip not found");
    const balance = round2(num(slip.netSalary) - num(slip.paidAmount));
    if (amount > balance) throw new HttpError(400, `Amount is more than the balance due (${balance.toFixed(2)})`);
    const pay = await tx.salaryPayment.create({
      data: { companyId, payslipId, staffId: slip.staffId, date: d, amount, mode, reference, createdById: userId },
    });
    const paid = round2(num(slip.paidAmount) + amount);
    await tx.payslip.update({ where: { id: slip.id }, data: { paidAmount: paid, status: payStatus(num(slip.netSalary), paid) } });
    await tx.ledgerEntry.create({
      data: {
        companyId,
        staffId: slip.staffId,
        date: d,
        type: "PAYMENT",
        refType: "PAYMENT",
        refId: pay.id,
        narration: `Salary paid for ${monthLabel(slip.year, slip.month)} by ${mode}${reference ? " (" + reference + ")" : ""}`,
        debit: amount,
      },
    });
    return pay;
  });
}

export async function createAdvance(companyId: string, data: { staffId: string; type: "ADVANCE" | "LOAN"; date: string; amount: number; installment?: number; mode?: string; remarks?: string }, userId?: string) {
  const d = parseDate(data.date);
  if (!d) throw new HttpError(400, "Invalid date");
  if (!(data.amount > 0)) throw new HttpError(400, "Amount must be more than 0");
  return prisma.$transaction(async (tx) => {
    const staff = await tx.staff.findFirst({ where: { id: data.staffId, companyId } });
    if (!staff) throw new HttpError(404, "Staff not found");
    const adv = await tx.staffAdvance.create({
      data: { companyId, staffId: staff.id, type: data.type, date: d, amount: round2(data.amount), installment: round2(data.installment || 0), mode: data.mode || "CASH", remarks: data.remarks, createdById: userId },
    });
    await tx.ledgerEntry.create({
      data: {
        companyId,
        staffId: staff.id,
        date: d,
        type: data.type,
        refType: "ADVANCE",
        refId: adv.id,
        narration: `${data.type === "LOAN" ? "Loan" : "Advance"} given by ${data.mode || "CASH"}${data.remarks ? " - " + data.remarks : ""}`,
        debit: round2(data.amount),
      },
    });
    return adv;
  });
}

export async function deleteAdvance(companyId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const adv = await tx.staffAdvance.findFirst({ where: { id, companyId } });
    if (!adv) throw new HttpError(404, "Not found");
    const out = await outstandingFor(tx, adv.staffId);
    const left = adv.type === "LOAN" ? out.loan : out.advance;
    if (left < num(adv.amount)) throw new HttpError(400, "Recovery has already been made against this. It cannot be deleted.");
    await tx.ledgerEntry.deleteMany({ where: { refType: "ADVANCE", refId: id } });
    await tx.staffAdvance.delete({ where: { id } });
    return adv;
  });
}

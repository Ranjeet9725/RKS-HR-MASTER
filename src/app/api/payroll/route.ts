import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { bulkGenerate, computeForStaff, generatePayslip } from "@/lib/services/payroll";
import { audit, notifyAdmins, notifyUser } from "@/lib/audit";
import { HttpError, monthEnd, monthLabel, monthStart, num, round2 } from "@/lib/util";
import { waNotify } from "@/lib/whatsapp";

export const GET = api("payroll.view", async ({ req, companyId }) => {
  const sp = req.nextUrl.searchParams;
  const staffId = sp.get("staffId");
  if (staffId) {
    // salary history of one staff
    return prisma.payslip.findMany({ where: { companyId, staffId }, orderBy: [{ year: "desc" }, { month: "desc" }], include: { payments: true } });
  }
  const year = Number(sp.get("year"));
  const month = Number(sp.get("month"));
  if (!year || !month) throw new HttpError(400, "Select month and year");
  const status = sp.get("status");
  const from = monthStart(year, month), to = monthEnd(year, month);
  const [slips, eligible] = await Promise.all([
    prisma.payslip.findMany({
      where: { companyId, year, month, ...(status ? { status: status as never } : {}) },
      include: { staff: { select: { id: true, name: true, staffCode: true, department: { select: { name: true } }, group: { select: { name: true } }, contractor: { select: { name: true } } } }, payments: { orderBy: { date: "asc" } } },
      orderBy: { staff: { staffCode: "asc" } },
    }),
    prisma.staff.findMany({
      where: { companyId, joiningDate: { lte: to }, OR: [{ leavingDate: null }, { leavingDate: { gte: from } }], status: { not: "INACTIVE" }, payslips: { none: { year, month } } },
      select: { id: true, name: true, staffCode: true },
      orderBy: { staffCode: "asc" },
    }),
  ]);
  const t = (k: "grossEarnings" | "netSalary" | "paidAmount" | "totalDeductions") => round2(slips.reduce((s, p) => s + num(p[k]), 0));
  return {
    slips,
    pending: eligible,
    totals: { count: slips.length, gross: t("grossEarnings"), deductions: t("totalDeductions"), net: t("netSalary"), paid: t("paidAmount"), due: round2(t("netSalary") - t("paidAmount")) },
  };
});

const genSchema = z.object({
  action: z.enum(["bulk", "single", "preview"]),
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  staffId: z.string().optional(),
  staffIds: z.array(z.string()).optional(),
  bonus: z.coerce.number().min(0).optional(),
  otherDeduction: z.coerce.number().min(0).optional(),
  lateDeduction: z.coerce.number().min(0).optional(),
  lateNote: z.string().max(120).optional(),
  advanceDeductionOverride: z.union([z.coerce.number().min(0), z.null()]).optional(),
  loanDeductionOverride: z.union([z.coerce.number().min(0), z.null()]).optional(),
  remarks: z.string().optional(),
});

export const POST = api("payroll.generate", async (ctx) => {
  const b = genSchema.parse(await body(ctx.req));
  const now = new Date();
  if (b.year > now.getFullYear() || (b.year === now.getFullYear() && b.month > now.getMonth() + 1)) throw new HttpError(400, "Cannot generate salary for a future month");
  if (b.action === "bulk") {
    const r = await bulkGenerate(ctx.companyId, b.year, b.month, ctx.user.id, b.staffIds);
    await audit(ctx, "BULK_GENERATE", "Payroll", null, { period: monthLabel(b.year, b.month), created: r.created.length, skipped: r.skipped.length });
    if (r.created.length) {
      await notifyAdmins(ctx.companyId, `Salary generated: ${monthLabel(b.year, b.month)}`, `${r.created.length} salary slips created`, "/payroll", ["SUPER_ADMIN", "HR_ADMIN", "ACCOUNTANT"]);
      await notifyStaff(ctx.companyId, b.year, b.month);
    }
    return r;
  }
  if (!b.staffId) throw new HttpError(400, "Select staff");
  const opts = { companyId: ctx.companyId, staffId: b.staffId, year: b.year, month: b.month, bonus: b.bonus, otherDeduction: b.otherDeduction, lateDeduction: b.lateDeduction, lateNote: b.lateNote, advanceDeductionOverride: b.advanceDeductionOverride, loanDeductionOverride: b.loanDeductionOverride, remarks: b.remarks, userId: ctx.user.id };
  if (b.action === "preview") {
    const dup = await prisma.payslip.findUnique({ where: { staffId_year_month: { staffId: b.staffId, year: b.year, month: b.month } } });
    const { staff, result } = await computeForStaff(prisma, opts);
    return { staff: { name: staff.name, staffCode: staff.staffCode, salaryType: staff.salaryType }, result, alreadyGenerated: !!dup };
  }
  const slip = await generatePayslip(opts);
  await audit(ctx, "GENERATE", "Payslip", slip.id, { staffId: b.staffId, period: monthLabel(b.year, b.month), net: num(slip.netSalary) });
  await notifyStaff(ctx.companyId, b.year, b.month, b.staffId);
  return slip;
});

async function notifyStaff(companyId: string, year: number, month: number, staffId?: string) {
  const slips = await prisma.payslip.findMany({ where: { companyId, year, month, ...(staffId ? { staffId } : {}) }, select: { staffId: true, netSalary: true, payableDays: true, grossEarnings: true, totalDeductions: true } });
  for (const s of slips)
    await waNotify(companyId, "SALARY_GENERATED", `Salary ${monthLabel(year, month)}: payable days ${num(s.payableDays)}, gross Rs.${num(s.grossEarnings).toFixed(2)}, deductions Rs.${num(s.totalDeductions).toFixed(2)}, net Rs.${num(s.netSalary).toFixed(2)}.`, { staffId: s.staffId });
  const users = await prisma.user.findMany({ where: { active: true, role: "STAFF", staff: { companyId, payslips: { some: { year, month } } }, ...(staffId ? { staffId } : {}) } });
  for (const u of users) await notifyUser(u.id, companyId, `Salary slip ready: ${monthLabel(year, month)}`, "Download it from My Salary.", "/portal");
}

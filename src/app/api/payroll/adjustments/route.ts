// Salary-sheet entries for a month (addition, late in / early out cut, other cut, remark), filled before generating salary.
import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError, monthEnd, monthLabel, monthStart, num } from "@/lib/util";

export const GET = api("payroll.view", async ({ req, companyId }) => {
  const sp = req.nextUrl.searchParams;
  const year = Number(sp.get("year")), month = Number(sp.get("month"));
  if (!year || !month) throw new HttpError(400, "Select month and year");
  const groupId = sp.get("groupId"), contractorId = sp.get("contractorId");
  const from = monthStart(year, month), to = monthEnd(year, month);
  const staff = await prisma.staff.findMany({
    where: { companyId, joiningDate: { lte: to }, OR: [{ leavingDate: null }, { leavingDate: { gte: from } }], status: { not: "INACTIVE" }, ...(groupId ? { groupId } : {}), ...(contractorId ? { contractorId } : {}) },
    select: {
      id: true, staffCode: true, name: true, thumbNo: true, group: { select: { name: true } }, contractor: { select: { name: true } },
      adjustments: { where: { year, month } }, payslips: { where: { year, month }, select: { id: true } },
    },
    orderBy: { staffCode: "asc" },
  });
  return staff.map((s) => {
    const a = s.adjustments[0];
    return {
      staffId: s.id, staffCode: s.staffCode, name: s.name, thumbNo: s.thumbNo, group: s.group?.name ?? "", contractor: s.contractor?.name ?? "",
      locked: s.payslips.length > 0,
      addition: a ? num(a.addition) : 0, lateDeduction: a ? num(a.lateDeduction) : 0, lateNote: a?.lateNote ?? "", otherDeduction: a ? num(a.otherDeduction) : 0, remarks: a?.remarks ?? "",
    };
  });
});

const schema = z.object({
  year: z.coerce.number().int(),
  month: z.coerce.number().int().min(1).max(12),
  rows: z
    .array(
      z.object({
        staffId: z.string(),
        addition: z.coerce.number().min(0),
        lateDeduction: z.coerce.number().min(0),
        lateNote: z.string().max(120).optional().nullable(),
        otherDeduction: z.coerce.number().min(0),
        remarks: z.string().max(200).optional().nullable(),
      }),
    )
    .min(1)
    .max(2000),
});

export const POST = api("payroll.generate", async (ctx) => {
  const b = schema.parse(await body(ctx.req));
  const ids = b.rows.map((r) => r.staffId);
  const staff = await prisma.staff.findMany({ where: { id: { in: ids }, companyId: ctx.companyId }, select: { id: true, name: true, payslips: { where: { year: b.year, month: b.month }, select: { id: true } } } });
  if (staff.length !== new Set(ids).size) throw new HttpError(400, "Unknown staff in request");
  const locked = staff.filter((s) => s.payslips.length);
  if (locked.length) throw new HttpError(400, `Salary already generated for ${locked.map((s) => s.name).join(", ")}. Delete that salary to change its entries.`);
  await prisma.$transaction(
    b.rows.map((r) =>
      prisma.payAdjustment.upsert({
        where: { staffId_year_month: { staffId: r.staffId, year: b.year, month: b.month } },
        create: { companyId: ctx.companyId, staffId: r.staffId, year: b.year, month: b.month, addition: r.addition, lateDeduction: r.lateDeduction, lateNote: r.lateNote || null, otherDeduction: r.otherDeduction, remarks: r.remarks || null },
        update: { addition: r.addition, lateDeduction: r.lateDeduction, lateNote: r.lateNote || null, otherDeduction: r.otherDeduction, remarks: r.remarks || null },
      }),
    ),
  );
  await audit(ctx, "SAVE", "SalarySheetEntries", null, { period: monthLabel(b.year, b.month), rows: b.rows.length });
  return { saved: b.rows.length };
});

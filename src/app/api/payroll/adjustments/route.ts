// Salary-sheet entries for a month, in the company's sheet format. Typed before generating salary:
// Sunday On/Off text, duty hours, working days, Addi, less (late in / early out) hours, advance, OT hours, other cut, remark.
// Empty working days / OT / advance = taken from attendance / advance register.
import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sheetPreview } from "@/lib/services/payroll";
import { sheetFigures, sundayText } from "@/lib/salary-sheet";
import { HttpError, monthEnd, monthLabel, monthStart, num } from "@/lib/util";

const n = (v: unknown) => (v == null ? null : num(v));

export const GET = api("payroll.view", async ({ req, companyId }) => {
  const sp = req.nextUrl.searchParams;
  const year = Number(sp.get("year")), month = Number(sp.get("month"));
  if (!year || !month) throw new HttpError(400, "Select month and year");
  const groupId = sp.get("groupId"), contractorId = sp.get("contractorId");
  const from = monthStart(year, month), to = monthEnd(year, month);
  const staff = await prisma.staff.findMany({
    where: { companyId, joiningDate: { lte: to }, OR: [{ leavingDate: null }, { leavingDate: { gte: from } }], status: { not: "INACTIVE" }, ...(groupId ? { groupId } : {}), ...(contractorId ? { contractorId } : {}) },
    select: {
      id: true, staffCode: true, name: true, thumbNo: true, payMode: true, salaryType: true, basicSalary: true, hra: true, conveyance: true, otherAllowance: true, dutyHours: true,
      group: { select: { name: true } }, contractor: { select: { name: true } },
      adjustments: { where: { year, month } }, payslips: { where: { year, month } },
    },
    orderBy: [{ thumbNo: "asc" }, { staffCode: "asc" }],
  });
  const preview = staff.length ? await sheetPreview(companyId, year, month, staff.map((s) => s.id)) : new Map();
  return staff.map((s) => {
    const a = s.adjustments[0];
    const slip = s.payslips[0];
    const pv = preview.get(s.id);
    const fig = sheetFigures(slip ?? pv!.result);
    const fixed = s.salaryType === "DAILY" ? num(s.basicSalary) : num(s.basicSalary) + num(s.hra) + num(s.conveyance) + num(s.otherAllowance);
    return {
      staffId: s.id, staffCode: s.staffCode, name: s.name, thumbNo: s.thumbNo, group: s.group?.name ?? "", contractor: s.contractor?.name ?? "", payMode: s.payMode,
      locked: !!slip, salary: fixed, salaryType: s.salaryType,
      shiftHours: pv?.rules.workHours ?? 8,
      sundayDefault: sundayText(null, pv?.rules.weeklyOffs ?? [0]),
      // typed entries ("" = automatic)
      sundayNote: a?.sundayNote ?? "",
      dutyHours: n(s.dutyHours),
      workingDays: n(a?.workingDays),
      addition: a ? num(a.addition) : 0,
      lessHours: a ? num(a.lessHours) : 0,
      lateDeduction: a ? num(a.lateDeduction) : 0,
      lateNote: a?.lateNote ?? "",
      advance: n(a?.advance),
      otHours: n(a?.otHours),
      otherDeduction: a ? num(a.otherDeduction) : 0,
      remarks: a?.remarks ?? "",
      // calculated (saved salary if generated, else preview)
      calc: fig,
    };
  });
});

const opt = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number().min(0).nullable());
const schema = z.object({
  year: z.coerce.number().int(),
  month: z.coerce.number().int().min(1).max(12),
  rows: z
    .array(
      z.object({
        staffId: z.string(),
        sundayNote: z.string().max(40).optional().nullable(),
        dutyHours: opt.refine((v) => v == null || v <= 24, "Duty hours must be 24 or less"),
        workingDays: opt.refine((v) => v == null || v <= 31, "Working days must be 31 or less"),
        addition: z.coerce.number().min(0),
        lessHours: z.coerce.number().min(0).max(400),
        lateDeduction: z.coerce.number().min(0),
        lateNote: z.string().max(120).optional().nullable(),
        advance: opt,
        otHours: opt.refine((v) => v == null || v <= 500, "OT hours look too high"),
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
    b.rows.flatMap((r) => {
      const data = {
        sundayNote: r.sundayNote?.trim() || null, workingDays: r.workingDays, addition: r.addition, lessHours: r.lessHours, lateDeduction: r.lateDeduction,
        lateNote: r.lateNote || null, advance: r.advance, otHours: r.otHours, otherDeduction: r.otherDeduction, remarks: r.remarks || null,
      };
      return [
        prisma.payAdjustment.upsert({
          where: { staffId_year_month: { staffId: r.staffId, year: b.year, month: b.month } },
          create: { companyId: ctx.companyId, staffId: r.staffId, year: b.year, month: b.month, ...data },
          update: data,
        }),
        prisma.staff.update({ where: { id: r.staffId }, data: { dutyHours: r.dutyHours } }),
      ];
    }),
  );
  await audit(ctx, "SAVE", "SalarySheetEntries", null, { period: monthLabel(b.year, b.month), rows: b.rows.length });
  return { saved: b.rows.length };
});

// Monthly attendance grid (GET) and bulk save of cells (POST).
import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { resolveRules, shiftInclude } from "@/lib/shifts";
import { HttpError, daysInMonth, monthEnd, monthStart, num, parseDate } from "@/lib/util";

const STATUSES = ["PRESENT", "ABSENT", "HALF_DAY", "WEEKLY_OFF", "HOLIDAY", "PAID_LEAVE", "UNPAID_LEAVE"] as const;

export const GET = api("attendance.view", async ({ req, companyId }) => {
  const sp = req.nextUrl.searchParams;
  const year = Number(sp.get("year"));
  const month = Number(sp.get("month"));
  if (!year || !month || month < 1 || month > 12) throw new HttpError(400, "Select month and year");
  const dept = sp.get("departmentId");
  const groupId = sp.get("groupId");
  const contractorId = sp.get("contractorId");
  const from = monthStart(year, month), to = monthEnd(year, month);
  const [company, staff, holidays, locked, defShift] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: companyId } }),
    prisma.staff.findMany({
      where: { companyId, ...(dept ? { departmentId: dept } : {}), ...(groupId ? { groupId } : {}), ...(contractorId ? { contractorId } : {}), joiningDate: { lte: to }, OR: [{ leavingDate: null }, { leavingDate: { gte: from } }], status: { not: "INACTIVE" } },
      include: { attendance: { where: { date: { gte: from, lte: to } } }, department: true, ...shiftInclude },
      orderBy: { staffCode: "asc" },
    }),
    prisma.holiday.findMany({ where: { companyId, date: { gte: from, lte: to } } }),
    prisma.payslip.findMany({ where: { companyId, year, month }, select: { staffId: true } }),
    prisma.shift.findFirst({ where: { companyId, isDefault: true } }),
  ]);
  const lockedSet = new Set(locked.map((l) => l.staffId));
  return {
    year,
    month,
    days: daysInMonth(year, month),
    weeklyOff: company.weeklyOff,
    holidays: holidays.map((h) => ({ date: h.date.toISOString().slice(0, 10), name: h.name })),
    staff: staff.map((s) => {
      const r = resolveRules(s, company.weeklyOff, defShift);
      return {
      id: s.id,
      staffCode: s.staffCode,
      name: s.name,
      department: s.department?.name ?? "",
      joiningDate: s.joiningDate.toISOString().slice(0, 10),
      leavingDate: s.leavingDate?.toISOString().slice(0, 10) ?? null,
      locked: lockedSet.has(s.id),
      weeklyOffs: r.weeklyOffs,
      shift: r.source === "Company" ? "" : r.shiftName,
      group: s.group?.name ?? "",
      contractor: s.contractor?.name ?? "",
      cells: Object.fromEntries(s.attendance.map((a) => [a.date.getUTCDate(), { status: a.status, ot: num(a.otHours), remarks: a.remarks, leave: !!a.leaveId }])),
      };
    }),
  };
});

const saveSchema = z.object({
  entries: z
    .array(
      z.object({
        staffId: z.string(),
        date: z.string(),
        status: z.enum([...STATUSES, "CLEAR"]),
        otHours: z.coerce.number().min(0).max(24).default(0),
        remarks: z.string().optional().nullable(),
      }),
    )
    .min(1)
    .max(5000),
});

export const POST = api("attendance.edit", async (ctx) => {
  const { entries } = saveSchema.parse(await body(ctx.req));
  const staffIds = [...new Set(entries.map((e) => e.staffId))];
  const staff = await prisma.staff.findMany({ where: { id: { in: staffIds }, companyId: ctx.companyId } });
  if (staff.length !== staffIds.length) throw new HttpError(400, "Unknown staff in request");
  const byId = new Map(staff.map((s) => [s.id, s]));
  // block edits on months whose salary is already generated
  const months = new Set<string>();
  for (const e of entries) {
    const d = parseDate(e.date);
    if (!d) throw new HttpError(400, `Invalid date ${e.date}`);
    const s = byId.get(e.staffId)!;
    if (d < s.joiningDate) throw new HttpError(400, `${s.name} joined on ${s.joiningDate.toISOString().slice(0, 10)}; cannot mark ${e.date}`);
    if (s.leavingDate && d > s.leavingDate) throw new HttpError(400, `${s.name} left on ${s.leavingDate.toISOString().slice(0, 10)}`);
    months.add(`${e.staffId}|${d.getUTCFullYear()}|${d.getUTCMonth() + 1}`);
  }
  for (const k of months) {
    const [staffId, y, m] = k.split("|");
    if (await prisma.payslip.findUnique({ where: { staffId_year_month: { staffId, year: +y, month: +m } } }))
      throw new HttpError(400, `Salary of ${byId.get(staffId)!.name} for ${m}/${y} is already generated. Delete that salary to change attendance.`);
  }
  let saved = 0, cleared = 0;
  await prisma.$transaction(async (tx) => {
    for (const e of entries) {
      const date = parseDate(e.date)!;
      if (e.status === "CLEAR") {
        cleared += (await tx.attendance.deleteMany({ where: { staffId: e.staffId, date, leaveId: null } })).count;
        continue;
      }
      const ot = e.status === "PRESENT" || e.status === "HALF_DAY" || e.status === "WEEKLY_OFF" || e.status === "HOLIDAY" ? e.otHours : 0;
      await tx.attendance.upsert({
        where: { staffId_date: { staffId: e.staffId, date } },
        create: { companyId: ctx.companyId, staffId: e.staffId, date, status: e.status, otHours: ot, remarks: e.remarks || null },
        update: { status: e.status, otHours: ot, remarks: e.remarks || null, leaveId: null },
      });
      saved++;
    }
  }, { timeout: 60000 });
  await audit(ctx, "SAVE", "Attendance", null, { saved, cleared, staff: staffIds.length });
  return { saved, cleared };
});

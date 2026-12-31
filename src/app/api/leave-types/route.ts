import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";

export const GET = api(null, async ({ companyId }) => prisma.leaveType.findMany({ where: { companyId }, orderBy: { code: "asc" } }));

const schema = z.object({
  id: z.string().optional(),
  code: z.string().trim().min(1).max(8).transform((s) => s.toUpperCase()),
  name: z.string().trim().min(2),
  annualQuota: z.coerce.number().min(0).max(366),
  paid: z.boolean(),
  active: z.boolean().default(true),
});

export const POST = api("leave.settings", async (ctx) => {
  const raw = await body<Record<string, unknown>>(ctx.req);
  if (raw.action === "allocate") {
    // per-staff override of yearly allotment
    const a = z.object({ staffId: z.string(), leaveTypeId: z.string(), year: z.coerce.number().int(), days: z.coerce.number().min(0).max(366) }).parse(raw);
    const staff = await prisma.staff.findFirst({ where: { id: a.staffId, companyId: ctx.companyId } });
    const lt = await prisma.leaveType.findFirst({ where: { id: a.leaveTypeId, companyId: ctx.companyId } });
    if (!staff || !lt) throw new HttpError(404, "Staff or leave type not found");
    await prisma.leaveAllocation.upsert({
      where: { staffId_leaveTypeId_year: { staffId: a.staffId, leaveTypeId: a.leaveTypeId, year: a.year } },
      create: a,
      update: { days: a.days },
    });
    await audit(ctx, "ALLOCATE", "LeaveAllocation", staff.id, { type: lt.code, year: a.year, days: a.days });
    return { ok: true };
  }
  const v = schema.parse(raw);
  if (v.id) {
    const ex = await prisma.leaveType.findFirst({ where: { id: v.id, companyId: ctx.companyId } });
    if (!ex) throw new HttpError(404, "Leave type not found");
    const t = await prisma.leaveType.update({ where: { id: v.id }, data: { code: v.code, name: v.name, annualQuota: v.annualQuota, paid: v.paid, active: v.active } });
    await audit(ctx, "UPDATE", "LeaveType", t.id, v);
    return t;
  }
  const t = await prisma.leaveType.create({ data: { companyId: ctx.companyId, code: v.code, name: v.name, annualQuota: v.annualQuota, paid: v.paid, active: v.active } });
  await audit(ctx, "CREATE", "LeaveType", t.id, v);
  return t;
});

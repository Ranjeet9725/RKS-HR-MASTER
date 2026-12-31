// Groups, contractors and shifts (time-tables with their own rules)
import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";

export const GET = api(["staff.view", "attendance.view", "payroll.view"], async ({ companyId }) => {
  const [groups, contractors, shifts] = await Promise.all([
    prisma.staffGroup.findMany({ where: { companyId }, include: { shift: { select: { name: true } }, _count: { select: { staff: true } } }, orderBy: { name: "asc" } }),
    prisma.contractor.findMany({ where: { companyId }, include: { shift: { select: { name: true } }, _count: { select: { staff: true } } }, orderBy: { name: "asc" } }),
    prisma.shift.findMany({ where: { companyId }, include: { _count: { select: { staff: true, groups: true, contractors: true } } }, orderBy: { name: "asc" } }),
  ]);
  return { groups, contractors, shifts };
});

const optId = z.preprocess((v) => (v ? String(v) : null), z.string().nullable());
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time as HH:MM");
const shiftSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name required"),
  startTime: time,
  endTime: time,
  workHours: z.coerce.number().min(1).max(24),
  weeklyOffs: z.array(z.coerce.number().int().min(0).max(6)).max(6),
  otMultiplier: z.coerce.number().min(0.5).max(5),
  salaryDivisor: z.coerce.number().int().refine((v) => v === 0 || (v >= 20 && v <= 31), "0 (days in month) or 20-31"),
  dailyPaidWeeklyOff: z.boolean(),
  dailyPaidHolidays: z.boolean(),
  isDefault: z.boolean(),
  notes: z.string().optional().nullable(),
});

export const POST = api("staff.edit", async (ctx) => {
  const raw = await body<Record<string, unknown>>(ctx.req);
  const { companyId } = ctx;
  const own = async (kind: string, id: unknown) => {
    if (!id) return;
    const m = kind === "group" ? prisma.staffGroup : kind === "contractor" ? prisma.contractor : prisma.shift;
    if (!(await (m as typeof prisma.shift).findFirst({ where: { id: String(id), companyId } }))) throw new HttpError(404, `${kind} not found`);
  };
  switch (raw.action) {
    case "save-group": {
      const v = z.object({ id: z.string().optional(), name: z.string().trim().min(1), shiftId: optId }).parse(raw);
      await own("group", v.id);
      await own("shift", v.shiftId);
      const g = v.id
        ? await prisma.staffGroup.update({ where: { id: v.id }, data: { name: v.name, shiftId: v.shiftId } })
        : await prisma.staffGroup.create({ data: { companyId, name: v.name, shiftId: v.shiftId } });
      await audit(ctx, v.id ? "UPDATE" : "CREATE", "Group", g.id, { name: g.name });
      return g;
    }
    case "save-contractor": {
      const v = z.object({ id: z.string().optional(), name: z.string().trim().min(1), phone: z.string().optional().nullable(), address: z.string().optional().nullable(), shiftId: optId, active: z.boolean().default(true) }).parse(raw);
      await own("contractor", v.id);
      await own("shift", v.shiftId);
      const { id, ...data } = v;
      const c = id ? await prisma.contractor.update({ where: { id }, data }) : await prisma.contractor.create({ data: { ...data, companyId } });
      await audit(ctx, id ? "UPDATE" : "CREATE", "Contractor", c.id, { name: c.name });
      return c;
    }
    case "save-shift": {
      const v = shiftSchema.parse(raw);
      await own("shift", v.id);
      const { id, ...data } = v;
      data.weeklyOffs = [...new Set(data.weeklyOffs)].sort();
      const sh = await prisma.$transaction(async (tx) => {
        if (data.isDefault) await tx.shift.updateMany({ where: { companyId, isDefault: true }, data: { isDefault: false } });
        return id ? tx.shift.update({ where: { id }, data }) : tx.shift.create({ data: { ...data, companyId } });
      });
      await audit(ctx, id ? "UPDATE" : "CREATE", "Shift", sh.id, { ...data, notes: undefined });
      return sh;
    }
    case "delete": {
      const kind = String(raw.kind);
      if (!["group", "contractor", "shift"].includes(kind)) throw new HttpError(400, "Unknown type");
      await own(kind, raw.id);
      const id = String(raw.id);
      // staff keep working; their link is cleared (falls back to the next rule level)
      if (kind === "group") await prisma.staffGroup.delete({ where: { id } });
      else if (kind === "contractor") await prisma.contractor.delete({ where: { id } });
      else await prisma.shift.delete({ where: { id } });
      await audit(ctx, "DELETE", kind, id, {});
      return { ok: true };
    }
  }
  throw new HttpError(400, "Unknown action");
});

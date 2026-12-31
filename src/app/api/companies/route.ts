import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";

export const GET = api(null, async ({ user }) => {
  if (user.role !== "SUPER_ADMIN") throw new HttpError(403, "Super Admin only");
  return prisma.company.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, code: true, name: true, address: true, active: true, createdAt: true, _count: { select: { staff: true, users: true } } } });
});

export const POST = api(null, async (ctx) => {
  if (ctx.user.role !== "SUPER_ADMIN") throw new HttpError(403, "Super Admin only");
  const raw = await body<Record<string, unknown>>(ctx.req);
  if (raw.action === "toggle") {
    const c = await prisma.company.findUnique({ where: { id: String(raw.id) } });
    if (!c) throw new HttpError(404, "Company not found");
    if (c.active && (await prisma.company.count({ where: { active: true } })) === 1) throw new HttpError(400, "At least one company must stay active");
    await prisma.company.update({ where: { id: c.id }, data: { active: !c.active } });
    await audit(ctx, c.active ? "DEACTIVATE" : "ACTIVATE", "Company", c.id, { name: c.name });
    return { ok: true };
  }
  const v = z
    .object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,8}$/, "Code: 2-8 letters/numbers (used in staff IDs)"), name: z.string().trim().min(2), address: z.string().trim().optional() })
    .parse(raw);
  const c = await prisma.company.create({ data: { code: v.code, name: v.name, address: v.address || null } });
  await prisma.leaveType.createMany({
    data: [
      { companyId: c.id, code: "CL", name: "Casual Leave", annualQuota: 12, paid: true },
      { companyId: c.id, code: "SL", name: "Sick Leave", annualQuota: 7, paid: true },
      { companyId: c.id, code: "LWP", name: "Leave Without Pay", annualQuota: 0, paid: false },
    ],
  });
  await audit(ctx, "CREATE", "Company", c.id, { code: c.code, name: c.name });
  return c;
});

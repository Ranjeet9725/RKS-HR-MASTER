import { prisma } from "./db";
import type { Ctx } from "./api";

export async function audit(ctx: Pick<Ctx, "user" | "companyId" | "ip">, action: string, entity: string, entityId?: string | null, details?: unknown) {
  await prisma.auditLog.create({
    data: {
      companyId: ctx.companyId,
      userId: ctx.user.id,
      action,
      entity,
      entityId: entityId ?? null,
      details: details === undefined ? undefined : JSON.parse(JSON.stringify(details)),
      ip: ctx.ip,
    },
  });
}

/** Notify every active admin-type user (Super Admin, HR Admin, optionally Accountant) of a company */
export async function notifyAdmins(companyId: string, title: string, body?: string, link?: string, roles: string[] = ["SUPER_ADMIN", "HR_ADMIN"]) {
  const users = await prisma.user.findMany({
    where: { active: true, role: { in: roles as never }, OR: [{ companyId }, { role: "SUPER_ADMIN" }] },
    select: { id: true },
  });
  if (users.length)
    await prisma.notification.createMany({ data: users.map((u) => ({ companyId, userId: u.id, title, body, link })) });
}

export async function notifyUser(userId: string, companyId: string | null, title: string, body?: string, link?: string) {
  await prisma.notification.create({ data: { userId, companyId, title, body, link } });
}

/** Next number for an auto-generated code (per company) - safe inside a transaction */
export async function nextCounter(tx: typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0], companyId: string, key: string) {
  const c = await tx.counter.upsert({
    where: { companyId_key: { companyId, key } },
    create: { companyId, key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return c.value;
}

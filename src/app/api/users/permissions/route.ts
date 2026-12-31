import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { PERMISSIONS, ROLES, Permission } from "@/lib/permissions";
import { permissionsFor } from "@/lib/auth";
import { HttpError } from "@/lib/util";

export const GET = api("users.manage", async () => {
  const matrix: Record<string, string[]> = {};
  for (const r of ROLES) matrix[r] = [...(await permissionsFor(r))];
  return { permissions: PERMISSIONS, matrix };
});

export const POST = api("users.manage", async (ctx) => {
  if (ctx.user.role !== "SUPER_ADMIN") throw new HttpError(403, "Only Super Admin can change role permissions");
  const b = await body<{ role: string; permission: string; on: boolean }>(ctx.req);
  if (!["HR_ADMIN", "ACCOUNTANT", "STAFF"].includes(b.role)) throw new HttpError(400, "Super Admin always has every permission");
  if (!(b.permission in PERMISSIONS)) throw new HttpError(400, "Unknown permission");
  // materialise current set first so defaults are kept when the role had none stored
  const current = await permissionsFor(b.role as never);
  await prisma.$transaction(async (tx) => {
    for (const p of current) await tx.rolePermission.upsert({ where: { role_permission: { role: b.role as never, permission: p } }, create: { role: b.role as never, permission: p }, update: {} });
    if (b.on) await tx.rolePermission.upsert({ where: { role_permission: { role: b.role as never, permission: b.permission } }, create: { role: b.role as never, permission: b.permission }, update: {} });
    else await tx.rolePermission.deleteMany({ where: { role: b.role as never, permission: b.permission } });
  });
  await audit(ctx, b.on ? "GRANT" : "REVOKE", "Permission", null, { role: b.role, permission: b.permission as Permission });
  return { ok: true };
});

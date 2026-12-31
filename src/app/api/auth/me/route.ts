import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { checkPassword, hashPassword, passwordProblem } from "@/lib/auth";
import { HttpError } from "@/lib/util";
import { audit } from "@/lib/audit";
import { NextResponse } from "next/server";
import { COMPANY_COOKIE } from "@/lib/session-token";

export const GET = api(null, async ({ user }) => {
  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const companies =
    user.role === "SUPER_ADMIN" ? await prisma.company.findMany({ where: { active: true }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }) : [];
  return { id: user.id, name: user.name, email: user.email, role: user.role, staffId: user.staffId, perms: [...user.perms], company, companies };
});

/** Change own password, or switch active company (Super Admin) */
export const POST = api(null, async (ctx) => {
  const b = await body<{ action: string; currentPassword?: string; newPassword?: string; companyId?: string }>(ctx.req);
  if (b.action === "change-password") {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id } });
    if (!(await checkPassword(String(b.currentPassword || ""), u.passwordHash))) throw new HttpError(400, "Current password is wrong");
    const prob = passwordProblem(String(b.newPassword || ""));
    if (prob) throw new HttpError(400, prob);
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(String(b.newPassword)), mustChangePassword: false } });
    await audit(ctx, "PASSWORD_CHANGE", "User", u.id);
    return { ok: true };
  }
  if (b.action === "switch-company") {
    if (ctx.user.role !== "SUPER_ADMIN") throw new HttpError(403, "Only Super Admin can switch company");
    const c = await prisma.company.findUnique({ where: { id: String(b.companyId) } });
    if (!c) throw new HttpError(404, "Company not found");
    const res = NextResponse.json({ ok: true });
    res.cookies.set(COMPANY_COOKIE, c.id, { httpOnly: true, sameSite: "lax", path: "/" });
    return res;
  }
  throw new HttpError(400, "Unknown action");
});

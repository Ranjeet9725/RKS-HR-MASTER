// Users: create (with one-time set-password link - admins never type or see passwords), edit role/active, reset link.
import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hashPassword, newToken, passwordProblem, sha256 } from "@/lib/auth";
import { HttpError } from "@/lib/util";

const appUrl = () =>
  (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")).replace(/\/$/, "");

async function issueLink(userId: string, hours: number) {
  const token = newToken();
  await prisma.user.update({ where: { id: userId }, data: { resetTokenHash: sha256(token), resetTokenExpiry: new Date(Date.now() + hours * 3600_000) } });
  return `${appUrl()}/reset-password?token=${token}`;
}

export const GET = api("users.manage", async ({ companyId, user }) => {
  const users = await prisma.user.findMany({
    where: user.role === "SUPER_ADMIN" ? { OR: [{ companyId }, { role: "SUPER_ADMIN" }] } : { companyId, role: { not: "SUPER_ADMIN" } },
    select: { id: true, name: true, email: true, username: true, role: true, active: true, lastLoginAt: true, createdAt: true, staffId: true, staff: { select: { name: true, staffCode: true } }, company: { select: { name: true } } },
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });
  return users;
});

const createSchema = z.object({
  name: z.string().trim().min(2),
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["SUPER_ADMIN", "HR_ADMIN", "ACCOUNTANT", "STAFF"]),
  staffId: z.string().optional().nullable(),
});

export const POST = api("users.manage", async (ctx) => {
  const raw = await body<Record<string, unknown>>(ctx.req);
  const isSuper = ctx.user.role === "SUPER_ADMIN";

  if (raw.action === "create") {
    const v = createSchema.parse(raw);
    if (v.role === "SUPER_ADMIN" && !isSuper) throw new HttpError(403, "Only Super Admin can create another Super Admin");
    if (v.role === "STAFF") {
      if (!v.staffId) throw new HttpError(400, "Select the staff record for a Staff login");
      const s = await prisma.staff.findFirst({ where: { id: v.staffId, companyId: ctx.companyId }, include: { user: true } });
      if (!s) throw new HttpError(404, "Staff not found");
      if (s.user) throw new HttpError(409, "This staff already has a login");
    }
    if (await prisma.user.findUnique({ where: { email: v.email } })) throw new HttpError(409, "Email already used");
    const u = await prisma.user.create({
      data: { name: v.name, email: v.email, role: v.role, companyId: ctx.companyId, staffId: v.role === "STAFF" ? v.staffId : null, passwordHash: await hashPassword(newToken()), mustChangePassword: false },
    });
    const link = await issueLink(u.id, 72);
    await audit(ctx, "CREATE", "User", u.id, { email: u.email, role: u.role });
    return { user: u, link, note: "Give this one-time link to the user to set their password. Valid 72 hours." };
  }

  const target = await prisma.user.findUnique({ where: { id: String(raw.id) } });
  if (!target) throw new HttpError(404, "User not found");
  if (!isSuper && (target.role === "SUPER_ADMIN" || target.companyId !== ctx.companyId)) throw new HttpError(403, "Not allowed for this user");

  if (raw.action === "update") {
    const v = z
      .object({
        name: z.string().trim().min(2),
        role: z.enum(["SUPER_ADMIN", "HR_ADMIN", "ACCOUNTANT", "STAFF"]),
        active: z.boolean(),
        username: z.preprocess((x) => (x ? String(x).trim() : null), z.string().regex(/^[A-Za-z][A-Za-z0-9_.]{3,39}$/, "Username: 4-40 letters, numbers, _ or . (start with a letter)").nullable()).optional(),
      })
      .parse(raw);
    if (v.username) {
      const clash = await prisma.user.findFirst({ where: { id: { not: String(raw.id) }, OR: [{ username: { equals: v.username, mode: "insensitive" } }, { email: v.username.toLowerCase() }] } });
      if (clash) throw new HttpError(409, "This username is already used");
    }
    if (v.role === "SUPER_ADMIN" && !isSuper) throw new HttpError(403, "Only Super Admin can grant Super Admin");
    if (target.id === ctx.user.id && (!v.active || v.role !== target.role)) throw new HttpError(400, "You cannot deactivate yourself or change your own role");
    if (target.role === "SUPER_ADMIN" && (v.role !== "SUPER_ADMIN" || !v.active)) {
      const others = await prisma.user.count({ where: { role: "SUPER_ADMIN", active: true, id: { not: target.id } } });
      if (!others) throw new HttpError(400, "At least one active Super Admin is required");
    }
    if (v.role === "STAFF" && !target.staffId) throw new HttpError(400, "A Staff login must be linked to a staff record. Create a new Staff user instead.");
    const u = await prisma.user.update({ where: { id: target.id }, data: { name: v.name, role: v.role, active: v.active, ...(v.username !== undefined ? { username: v.username } : {}) } });
    await audit(ctx, "UPDATE", "User", u.id, { role: v.role, active: v.active });
    return u;
  }
  if (raw.action === "reset-link") {
    const link = await issueLink(target.id, 24);
    await audit(ctx, "RESET_LINK", "User", target.id, { email: target.email });
    return { link, note: "One-time link, valid 24 hours. Old password keeps working until it is used." };
  }
  if (raw.action === "set-password") {
    // admin types a new password for the user (e.g. staff who forgot it); the user is asked to change it after login
    const pw = String(raw.password || "");
    const prob = passwordProblem(pw);
    if (prob) throw new HttpError(400, prob);
    await prisma.user.update({ where: { id: target.id }, data: { passwordHash: await hashPassword(pw), resetTokenHash: null, resetTokenExpiry: null, mustChangePassword: target.id !== ctx.user.id && raw.mustChange !== false } });
    await audit(ctx, "SET_PASSWORD", "User", target.id, { email: target.email });
    return { ok: true };
  }
  throw new HttpError(400, "Unknown action");
});

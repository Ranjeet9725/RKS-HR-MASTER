import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { prisma } from "./db";
import { COMPANY_COOKIE, SESSION_COOKIE, verifySession } from "./session-token";
import { DEFAULT_PERMISSIONS, PERMISSIONS, Permission, RoleName } from "./permissions";
import { createHash, randomBytes } from "node:crypto";

export const hashPassword = (p: string) => bcrypt.hash(p, 10);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

export function passwordProblem(p: string): string | null {
  if (!p || p.length < 8) return "Password must be at least 8 characters";
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return "Password must contain letters and numbers";
  return null;
}

export async function permissionsFor(role: RoleName): Promise<Set<Permission>> {
  if (role === "SUPER_ADMIN") return new Set(Object.keys(PERMISSIONS) as Permission[]);
  const rows = await prisma.rolePermission.findMany({ where: { role } });
  if (rows.length === 0 && role !== "STAFF") {
    // not configured yet -> defaults
    return new Set(DEFAULT_PERMISSIONS[role]);
  }
  return new Set(rows.map((r) => r.permission as Permission));
}

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: RoleName;
  staffId: string | null;
  companyId: string; // active company
  homeCompanyId: string | null;
  mustChangePassword: boolean;
  perms: Set<Permission>;
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  const s = await verifySession(jar.get(SESSION_COOKIE)?.value);
  if (!s) return null;
  const u = await prisma.user.findUnique({ where: { id: s.uid } });
  if (!u || !u.active) return null;
  let companyId = u.companyId;
  if (u.role === "SUPER_ADMIN") {
    const wanted = jar.get(COMPANY_COOKIE)?.value;
    const c = wanted ? await prisma.company.findUnique({ where: { id: wanted } }) : null;
    companyId = c?.id ?? companyId ?? (await prisma.company.findFirst({ orderBy: { createdAt: "asc" } }))?.id ?? null;
  }
  if (!companyId) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role as RoleName,
    staffId: u.staffId,
    companyId,
    homeCompanyId: u.companyId,
    mustChangePassword: u.mustChangePassword,
    perms: await permissionsFor(u.role as RoleName),
  };
}

export async function clientInfo() {
  const h = await headers();
  return {
    ip: (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "local",
    userAgent: h.get("user-agent") || "",
  };
}

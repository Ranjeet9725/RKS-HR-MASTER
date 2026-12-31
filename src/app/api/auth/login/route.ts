import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkPassword, clientInfo } from "@/lib/auth";
import { signSession, SESSION_COOKIE } from "@/lib/session-token";

export async function POST(req: NextRequest) {
  const { email, password } = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const { ip, userAgent } = await clientInfo();
  // login id = email, mobile number (staff sign-up) or username
  const em = String(email || "").trim().toLowerCase();
  if (!em || !password) return NextResponse.json({ error: "Login ID and password are required" }, { status: 400 });

  const recentFails = await prisma.loginHistory.count({
    where: { email: em, success: false, createdAt: { gte: new Date(Date.now() - 15 * 60000) } },
  });
  if (recentFails >= 5) {
    await prisma.loginHistory.create({ data: { email: em, success: false, reason: "Locked (too many attempts)", ip, userAgent } });
    return NextResponse.json({ error: "Too many failed attempts. Try again after 15 minutes." }, { status: 429 });
  }
  const user = await prisma.user.findFirst({ where: { OR: [{ email: em }, { username: { equals: em, mode: "insensitive" } }] } });
  const ok = user ? await checkPassword(String(password), user.passwordHash) : false;
  if (!user || !ok || !user.active) {
    await prisma.loginHistory.create({
      data: { email: em, userId: user?.id, success: false, reason: !user ? "Unknown login ID" : !ok ? "Wrong password" : "Account deactivated", ip, userAgent },
    });
    return NextResponse.json({ error: user && ok && !user.active ? "Your account is deactivated. Contact admin." : "Wrong login ID or password" }, { status: 401 });
  }
  await prisma.$transaction([
    prisma.loginHistory.create({ data: { email: em, userId: user.id, success: true, ip, userAgent } }),
    prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
  ]);
  const token = await signSession({ uid: user.id, role: user.role });
  const res = NextResponse.json({ ok: true, role: user.role, mustChangePassword: user.mustChangePassword });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" && req.nextUrl.protocol === "https:", maxAge: 12 * 3600 });
  return res;
}

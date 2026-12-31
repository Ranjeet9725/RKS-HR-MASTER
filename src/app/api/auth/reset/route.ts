import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { hashPassword, passwordProblem, sha256 } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const { token, password } = (await req.json().catch(() => ({}))) as { token?: string; password?: string };
  if (!token) return NextResponse.json({ error: "Reset link is invalid" }, { status: 400 });
  const prob = passwordProblem(String(password || ""));
  if (prob) return NextResponse.json({ error: prob }, { status: 400 });
  const user = await prisma.user.findFirst({ where: { resetTokenHash: sha256(token), resetTokenExpiry: { gt: new Date() } } });
  if (!user) return NextResponse.json({ error: "Reset link is invalid or expired. Ask admin for a new one." }, { status: 400 });
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(String(password)), resetTokenHash: null, resetTokenExpiry: null, mustChangePassword: false },
  });
  await prisma.auditLog.create({ data: { userId: user.id, companyId: user.companyId, action: "PASSWORD_RESET", entity: "User", entityId: user.id } });
  return NextResponse.json({ ok: true });
}

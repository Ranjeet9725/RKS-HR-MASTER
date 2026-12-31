// "Forgot password": no email server is assumed, so the request notifies Super Admins,
// who issue a one-time reset link from Users. The response never reveals whether the email exists.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function POST(req: NextRequest) {
  const { email } = (await req.json().catch(() => ({}))) as { email?: string };
  const em = String(email || "").trim().toLowerCase();
  const user = em ? await prisma.user.findUnique({ where: { email: em } }) : null;
  if (user && user.active) {
    const admins = await prisma.user.findMany({ where: { role: "SUPER_ADMIN", active: true }, select: { id: true } });
    await prisma.notification.createMany({
      data: admins.map((a) => ({
        userId: a.id,
        companyId: user.companyId,
        title: "Password reset requested",
        body: `${user.name} (${user.email}) asked to reset their password. Open Users and click "Reset link".`,
        link: "/users",
      })),
    });
  }
  return NextResponse.json({ ok: true, message: "If this email is registered, the admin has been informed. They will give you a reset link." });
}

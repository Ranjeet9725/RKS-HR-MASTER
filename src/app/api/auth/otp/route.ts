// Staff self sign-up with OTP to the mobile number saved in Staff Master.
// Works only when the company has "OTP sign-up" switched on. If WhatsApp sending is live the OTP goes to the staff on WhatsApp;
// otherwise it goes to the admins' notification bell and an admin tells the staff member (admin-approved sign-up).
// POST {action:"request", phone}  ->  POST {action:"verify", phone, code, password}
import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { clientInfo, hashPassword, passwordProblem, sha256 } from "@/lib/auth";
import { sendWhatsApp, waConfigured } from "@/lib/whatsapp";
import { notifyAdmins } from "@/lib/audit";

const last10 = (p: string) => p.replace(/\D/g, "").slice(-10);

async function findStaff(phone: string) {
  const candidates = await prisma.staff.findMany({
    where: { phone: { contains: phone.slice(-4) }, status: "ACTIVE", user: null, company: { otpSignupEnabled: true, active: true } },
    include: { company: true },
  });
  return candidates.find((s) => last10(s.phone || "") === phone) || null;
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { action?: string; phone?: string; code?: string; password?: string };
  const phone = last10(String(b.phone || ""));
  if (phone.length !== 10) return NextResponse.json({ error: "Enter your 10 digit mobile number" }, { status: 400 });
  const { ip } = await clientInfo();

  if (b.action === "request") {
    const recent = await prisma.otpRequest.count({ where: { phone, createdAt: { gte: new Date(Date.now() - 15 * 60000) } } });
    if (recent >= 3) return NextResponse.json({ error: "Too many OTP requests. Try after 15 minutes." }, { status: 429 });
    const staff = await findStaff(phone);
    const generic = { ok: true, message: "If this number is registered with an active staff record, an OTP has been sent on WhatsApp." };
    if (!staff) return NextResponse.json(generic);
    const viaWa = staff.company.waEnabled && staff.company.waLive && waConfigured();
    const code = String(randomInt(100000, 1000000));
    const r = await prisma.otpRequest.create({ data: { phone, staffId: staff.id, codeHash: "", expiresAt: new Date(Date.now() + 10 * 60000), ip } });
    await prisma.otpRequest.update({ where: { id: r.id }, data: { codeHash: sha256(code + r.id) } });
    if (viaWa) {
      await sendWhatsApp(staff.companyId, staff.phone, staff.name, "OTP", `Your sign-up OTP is ${code}. It is valid for 10 minutes. Do not share it.`, { secret: code });
      return NextResponse.json(generic);
    }
    await notifyAdmins(staff.companyId, `Sign-up OTP for ${staff.name} (${staff.staffCode})`, `OTP ${code} - valid 10 minutes. Tell it only to ${staff.name} on ${staff.phone}.`, "/users", ["SUPER_ADMIN", "HR_ADMIN"]);
    return NextResponse.json({ ok: true, message: "WhatsApp is not on yet, so your OTP has been sent to the HR admin. Ask HR for the OTP (valid 10 minutes)." });
  }

  if (b.action === "verify") {
    const prob = passwordProblem(String(b.password || ""));
    if (prob) return NextResponse.json({ error: prob }, { status: 400 });
    const r = await prisma.otpRequest.findFirst({ where: { phone, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
    if (!r) return NextResponse.json({ error: "OTP expired. Request a new one." }, { status: 400 });
    if (r.attempts >= 5) return NextResponse.json({ error: "Too many wrong attempts. Request a new OTP." }, { status: 429 });
    if (sha256(String(b.code || "").trim() + r.id) !== r.codeHash) {
      await prisma.otpRequest.update({ where: { id: r.id }, data: { attempts: { increment: 1 } } });
      return NextResponse.json({ error: "Wrong OTP" }, { status: 400 });
    }
    const staff = await prisma.staff.findUnique({ where: { id: r.staffId }, include: { user: true } });
    if (!staff || staff.user) return NextResponse.json({ error: "A login already exists for this staff. Use Login." }, { status: 409 });
    if (await prisma.user.findUnique({ where: { email: phone } })) return NextResponse.json({ error: "This mobile number is already used as a login." }, { status: 409 });
    const u = await prisma.user.create({ data: { email: phone, name: staff.name, role: "STAFF", companyId: staff.companyId, staffId: staff.id, passwordHash: await hashPassword(String(b.password)) } });
    await prisma.otpRequest.update({ where: { id: r.id }, data: { usedAt: new Date() } });
    await prisma.auditLog.create({ data: { companyId: staff.companyId, userId: u.id, action: "OTP_SIGNUP", entity: "User", entityId: u.id, ip, details: { staffCode: staff.staffCode } } });
    return NextResponse.json({ ok: true, login: phone });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

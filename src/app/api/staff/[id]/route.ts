import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { checkRefs, guardStaff, staffSchema } from "@/lib/services/staff";
import { num, round2, todayUTC } from "@/lib/util";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";
import { outstandingFor } from "@/lib/services/payroll";

export const GET = api("staff.view", async ({ params, companyId, can }) => {
  const s = await prisma.staff.findFirst({
    where: { id: params.id, companyId },
    include: { department: true, group: true, contractor: true, shift: true, revisions: { orderBy: { effectiveFrom: "desc" }, take: 20 }, documents: { select: { id: true, name: true, docType: true, mimeType: true, size: true, uploadedAt: true } }, user: { select: { id: true, email: true, active: true } } },
  });
  if (!s) throw new HttpError(404, "Staff not found");
  return { ...guardStaff(s, can("staff.aadhaar")), outstanding: await outstandingFor(prisma, s.id) };
});

export const PUT = api("staff.edit", async (ctx) => {
  const existing = await prisma.staff.findFirst({ where: { id: ctx.params.id, companyId: ctx.companyId } });
  if (!existing) throw new HttpError(404, "Staff not found");
  const raw = await body<Record<string, unknown>>(ctx.req);
  // A user without Aadhaar permission sees a masked value; keep the stored one unless a full new number is sent
  if (!ctx.can("staff.aadhaar") && typeof raw.aadhaar === "string" && raw.aadhaar.includes("X")) raw.aadhaar = existing.aadhaar;
  const input = staffSchema.parse(raw);
  await checkRefs(prisma, ctx.companyId, input);
  const s = await prisma.staff.update({ where: { id: existing.id }, data: input });
  // salary change = increment history (old salary, increment, new salary)
  if (round2(num(existing.basicSalary)) !== round2(input.basicSalary)) {
    await prisma.salaryRevision.create({
      data: { companyId: ctx.companyId, staffId: s.id, effectiveFrom: todayUTC(), oldBasic: existing.basicSalary, increment: round2(input.basicSalary - num(existing.basicSalary)), newBasic: input.basicSalary, createdById: ctx.user.id },
    });
  }
  const changed = Object.keys(input).filter((k) => String((existing as Record<string, unknown>)[k] ?? "") !== String((s as Record<string, unknown>)[k] ?? ""));
  await audit(ctx, "UPDATE", "Staff", s.id, { staffCode: s.staffCode, changed: changed.filter((k) => k !== "aadhaar").concat(changed.includes("aadhaar") ? ["aadhaar (hidden)"] : []) });
  return guardStaff(s, ctx.can("staff.aadhaar"));
});

export const DELETE = api("staff.edit", async (ctx) => {
  const s = await prisma.staff.findFirst({ where: { id: ctx.params.id, companyId: ctx.companyId }, include: { _count: { select: { payslips: true, advances: true, ledger: true } } } });
  if (!s) throw new HttpError(404, "Staff not found");
  if (s._count.payslips || s._count.advances || s._count.ledger)
    throw new HttpError(400, "This staff has salary / advance history. Set status to LEFT instead of deleting.");
  await prisma.user.updateMany({ where: { staffId: s.id }, data: { staffId: null, active: false } });
  await prisma.staff.delete({ where: { id: s.id } });
  await audit(ctx, "DELETE", "Staff", s.id, { staffCode: s.staffCode, name: s.name });
  return { ok: true };
});

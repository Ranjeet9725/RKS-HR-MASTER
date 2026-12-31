// Issued letter: GET = PDF, POST = send on WhatsApp to the staff, DELETE = remove from register
import { api, fileResponse } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { letterPdf } from "@/lib/letters";
import { sendWhatsAppDocument } from "@/lib/whatsapp";
import { HttpError } from "@/lib/util";

async function find(companyId: string, id: string) {
  const l = await prisma.issuedLetter.findFirst({ where: { id, companyId }, include: { staff: true } });
  if (!l) throw new HttpError(404, "Letter not found");
  return l;
}

export const GET = api(null, async ({ params, companyId, can, user }) => {
  const l = await find(companyId, params.id);
  if (!can("letters.manage") && (!l.staffId || l.staffId !== user.staffId)) throw new HttpError(404, "Letter not found");
  const pdf = await letterPdf(companyId, l.title, l.body, l.refNo);
  return fileResponse(pdf, `${l.title.replace(/\s+/g, "_")}_${l.staff?.staffCode ?? l.refNo}.pdf`, "application/pdf", true);
});

export const POST = api("letters.manage", async (ctx) => {
  const l = await find(ctx.companyId, ctx.params.id);
  if (!l.staff) throw new HttpError(400, "This letter is not linked to a staff. Download the PDF and send it from Documents.");
  const pdf = await letterPdf(ctx.companyId, l.title, l.body, l.refNo);
  const r = await sendWhatsAppDocument(ctx.companyId, l.staff.phone, l.staff.name, { name: `${l.title}.pdf`, mimeType: "application/pdf", data: pdf }, l.title);
  await audit(ctx, "SEND_WHATSAPP", "Letter", l.id, { status: r.status });
  return r;
});

export const DELETE = api("letters.manage", async (ctx) => {
  const l = await find(ctx.companyId, ctx.params.id);
  await prisma.issuedLetter.delete({ where: { id: l.id } });
  await audit(ctx, "DELETE", "Letter", l.id, { refNo: l.refNo });
  return { ok: true };
});

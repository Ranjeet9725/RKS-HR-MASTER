import { z } from "zod";
import { api, body, fileResponse } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sendWhatsAppDocument } from "@/lib/whatsapp";
import { HttpError } from "@/lib/util";

async function find(companyId: string, id: string) {
  const d = await prisma.sharedDocument.findFirst({ where: { id, companyId } });
  if (!d) throw new HttpError(404, "Document not found");
  return d;
}

export const GET = api("documents.send", async ({ params, companyId }) => {
  const d = await find(companyId, params.id);
  return fileResponse(d.data, d.name, d.mimeType, true);
});

/** Send on WhatsApp to selected staff (their saved mobile) and/or typed numbers */
export const POST = api("documents.send", async (ctx) => {
  const d = await find(ctx.companyId, ctx.params.id);
  const b = z.object({ staffIds: z.array(z.string()).default([]), numbers: z.string().default(""), caption: z.string().max(500).default("") }).parse(await body(ctx.req));
  const staff = b.staffIds.length ? await prisma.staff.findMany({ where: { companyId: ctx.companyId, id: { in: b.staffIds } }, select: { name: true, phone: true } }) : [];
  const targets = [...staff.map((s) => ({ to: s.phone, name: s.name })), ...b.numbers.split(/[,\s]+/).filter(Boolean).map((n) => ({ to: n, name: null }))];
  if (!targets.length) throw new HttpError(400, "Select staff or type at least one number");
  if (targets.length > 1000) throw new HttpError(400, "Too many recipients at once (max 1000)");
  const results = [];
  for (const t of targets) results.push({ to: t.to, name: t.name, ...(await sendWhatsAppDocument(ctx.companyId, t.to, t.name, d, b.caption)) });
  await audit(ctx, "SEND_WHATSAPP", "SharedDocument", d.id, { name: d.name, recipients: targets.length });
  return { results };
});

export const DELETE = api("documents.send", async (ctx) => {
  const d = await find(ctx.companyId, ctx.params.id);
  await prisma.sharedDocument.delete({ where: { id: d.id } });
  await audit(ctx, "DELETE", "SharedDocument", d.id, { name: d.name });
  return { ok: true };
});

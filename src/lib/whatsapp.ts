// WhatsApp notifications through Meta WhatsApp Cloud API.
// Safe by default: nothing is sent unless the company has WhatsApp enabled AND "live" switched on AND
// WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID are set in .env. Otherwise messages are only logged (DRY_RUN).
import { prisma } from "./db";

export function normalizeNumber(n?: string | null): string | null {
  if (!n) return null;
  const d = n.replace(/\D/g, "");
  if (d.length === 10) return "91" + d;
  if (d.length === 12 && d.startsWith("91")) return d;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
}

export function waConfigured() {
  return !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

async function deliver(to: string, body: string, template: string | null, lang: string) {
  const base = (process.env.WHATSAPP_API_BASE || "https://graph.facebook.com/v21.0").replace(/\/$/, "");
  const payload = template
    ? { messaging_product: "whatsapp", to, type: "template", template: { name: template, language: { code: lang }, components: [{ type: "body", parameters: [{ type: "text", text: body.slice(0, 1000) }] }] } }
    : { messaging_product: "whatsapp", to, type: "text", text: { preview_url: false, body: body.slice(0, 4000) } };
  const res = await fetch(`${base}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`WhatsApp API ${res.status}: ${text.slice(0, 300)}`);
  return text.slice(0, 500);
}

/** Send (or log) one message. Never throws. */
export async function sendWhatsApp(companyId: string, to: string | null, toName: string | null, event: string, body: string, opts: { secret?: string } = {}) {
  // secrets (OTP) are masked in the stored log
  const logBody = (t: string) => (opts.secret ? t.split(opts.secret).join("******") : t);
  try {
    const c = await prisma.company.findUnique({ where: { id: companyId } });
    if (!c?.waEnabled) return;
    const num = normalizeNumber(to);
    if (!num) {
      await prisma.whatsAppMessage.create({ data: { companyId, to: to || "-", toName, event, body: logBody(body), status: "SKIPPED", error: "No valid mobile number saved" } });
      return;
    }
    const text = `${c.name}\n${body}`;
    if (!c.waLive || !waConfigured()) {
      await prisma.whatsAppMessage.create({ data: { companyId, to: num, toName, event, body: logBody(text), status: "DRY_RUN", error: !waConfigured() ? "WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID not set" : "Live sending is off" } });
      return;
    }
    try {
      const r = await deliver(num, text, c.waTemplate || null, c.waLang || "en");
      await prisma.whatsAppMessage.create({ data: { companyId, to: num, toName, event, body: logBody(text), status: "SENT", response: r } });
    } catch (e) {
      await prisma.whatsAppMessage.create({ data: { companyId, to: num, toName, event, body: logBody(text), status: "FAILED", error: (e as Error).message.slice(0, 500) } });
    }
  } catch (e) {
    console.error("whatsapp", e);
  }
}

/** Send a saved document (PDF/image) on WhatsApp: uploads media, then sends it. Logs DRY_RUN when not live. Never throws. */
export async function sendWhatsAppDocument(companyId: string, to: string | null, toName: string | null, doc: { name: string; mimeType: string; data: Uint8Array }, caption: string) {
  const c = await prisma.company.findUnique({ where: { id: companyId } });
  const num = normalizeNumber(to);
  const body = `Document: ${doc.name}${caption ? " - " + caption : ""}`;
  if (!c?.waEnabled) return { status: "SKIPPED", error: "WhatsApp is switched off in Integrations" };
  if (!num) {
    await prisma.whatsAppMessage.create({ data: { companyId, to: to || "-", toName, event: "DOCUMENT", body, status: "SKIPPED", error: "No valid mobile number" } });
    return { status: "SKIPPED", error: "No valid mobile number" };
  }
  if (!c.waLive || !waConfigured()) {
    const error = !waConfigured() ? "WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID not set" : "Live sending is off";
    await prisma.whatsAppMessage.create({ data: { companyId, to: num, toName, event: "DOCUMENT", body, status: "DRY_RUN", error } });
    return { status: "DRY_RUN", error };
  }
  try {
    const base = (process.env.WHATSAPP_API_BASE || "https://graph.facebook.com/v21.0").replace(/\/$/, "");
    const fd = new FormData();
    fd.append("messaging_product", "whatsapp");
    fd.append("type", doc.mimeType);
    fd.append("file", new Blob([doc.data as BlobPart], { type: doc.mimeType }), doc.name);
    const up = await fetch(`${base}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/media`, { method: "POST", headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, body: fd, signal: AbortSignal.timeout(30000) });
    const upJson = (await up.json().catch(() => ({}))) as { id?: string };
    if (!up.ok || !upJson.id) throw new Error(`Media upload failed (${up.status})`);
    const isImage = doc.mimeType.startsWith("image/");
    const payload = isImage
      ? { messaging_product: "whatsapp", to: num, type: "image", image: { id: upJson.id, caption } }
      : { messaging_product: "whatsapp", to: num, type: "document", document: { id: upJson.id, filename: doc.name, caption } };
    const res = await fetch(`${base}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`WhatsApp API ${res.status}: ${text.slice(0, 300)}`);
    await prisma.whatsAppMessage.create({ data: { companyId, to: num, toName, event: "DOCUMENT", body, status: "SENT", response: text.slice(0, 500) } });
    return { status: "SENT" };
  } catch (e) {
    const error = (e as Error).message.slice(0, 500);
    await prisma.whatsAppMessage.create({ data: { companyId, to: num, toName, event: "DOCUMENT", body, status: "FAILED", error } });
    return { status: "FAILED", error };
  }
}

/** Notify a staff member (their saved phone) and/or the company admin numbers. */
export async function waNotify(companyId: string, event: string, message: string, opts: { staffId?: string | null; admins?: boolean } = {}) {
  const jobs: Promise<void>[] = [];
  if (opts.staffId) {
    const s = await prisma.staff.findUnique({ where: { id: opts.staffId }, select: { name: true, phone: true } });
    if (s) jobs.push(sendWhatsApp(companyId, s.phone, s.name, event, message));
  }
  if (opts.admins) {
    const c = await prisma.company.findUnique({ where: { id: companyId }, select: { waAdminNumbers: true, waEnabled: true } });
    if (c?.waEnabled)
      for (const n of (c.waAdminNumbers || "").split(/[,\s]+/).filter(Boolean)) jobs.push(sendWhatsApp(companyId, n, "Admin", event, message));
  }
  await Promise.all(jobs);
}

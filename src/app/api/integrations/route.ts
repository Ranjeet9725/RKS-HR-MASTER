import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { LEDGER_KEYS, ledgerMap } from "@/lib/tally";
import { waConfigured } from "@/lib/whatsapp";
import { sheetsConfigured } from "@/lib/sheets";
import { HttpError } from "@/lib/util";

export const GET = api(["integrations.edit", "tally.view", "documents.send", "sheets.sync"], async ({ companyId }) => {
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  return {
    tally: { url: c.tallyUrl, companyName: c.tallyCompanyName, liveEnabled: c.tallyLiveEnabled, serverAllowsLive: process.env.TALLY_ALLOW_LIVE === "true" },
    ledgers: await ledgerMap(companyId),
    ledgerKeys: LEDGER_KEYS,
    whatsapp: { enabled: c.waEnabled, live: c.waLive, adminNumbers: c.waAdminNumbers, template: c.waTemplate, lang: c.waLang, configured: waConfigured() },
    otp: { enabled: c.otpSignupEnabled },
    sheets: { configured: sheetsConfigured(), sheetId: c.sheetId || process.env.GOOGLE_SHEET_ID || null },
  };
});

const schema = z.object({
  section: z.enum(["tally", "ledgers", "whatsapp", "otp"]),
  url: z.string().trim().optional().nullable(),
  companyName: z.string().trim().optional().nullable(),
  liveEnabled: z.boolean().optional(),
  ledgers: z.record(z.string(), z.string()).optional(),
  enabled: z.boolean().optional(),
  live: z.boolean().optional(),
  adminNumbers: z.string().optional().nullable(),
  template: z.string().trim().optional().nullable(),
  lang: z.string().trim().optional(),
});

export const PUT = api("integrations.edit", async (ctx) => {
  const v = schema.parse(await body(ctx.req));
  const id = ctx.companyId;
  if (v.section === "tally") {
    if (v.url && !/^https?:\/\/[^\s]+$/.test(v.url)) throw new HttpError(400, "Tally URL must look like http://host:9000");
    await prisma.company.update({ where: { id }, data: { tallyUrl: v.url || null, tallyCompanyName: v.companyName || null, tallyLiveEnabled: !!v.liveEnabled } });
  } else if (v.section === "ledgers") {
    for (const [key, name] of Object.entries(v.ledgers || {})) {
      if (!(key in LEDGER_KEYS)) continue;
      if (!name.trim()) throw new HttpError(400, `Ledger name for ${key} is empty`);
      await prisma.tallyLedgerMap.upsert({ where: { companyId_key: { companyId: id, key } }, create: { companyId: id, key, ledgerName: name.trim() }, update: { ledgerName: name.trim() } });
    }
  } else if (v.section === "whatsapp") {
    await prisma.company.update({ where: { id }, data: { waEnabled: !!v.enabled, waLive: !!v.live, waAdminNumbers: v.adminNumbers || null, waTemplate: v.template || null, waLang: v.lang || "en" } });
  } else if (v.section === "otp") {
    await prisma.company.update({ where: { id }, data: { otpSignupEnabled: !!v.enabled } });
  }
  await audit(ctx, "UPDATE", "Integration", v.section, { ...v, ledgers: v.ledgers ? Object.keys(v.ledgers) : undefined });
  return { ok: true };
});

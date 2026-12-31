import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { REGISTERS, Register, registerRows, sheetsConfigured, syncToSheets } from "@/lib/sheets";
import { HttpError } from "@/lib/util";

export const GET = api("sheets.sync", async ({ companyId, req }) => {
  const preview = req.nextUrl.searchParams.get("preview") as Register | null;
  if (preview) {
    if (!REGISTERS.includes(preview)) throw new HttpError(400, "Unknown register");
    const rows = await registerRows(companyId, preview);
    return { register: preview, total: rows.length - 1, rows: rows.slice(0, 21) };
  }
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const logs = await prisma.syncLog.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, take: 30 });
  return { configured: sheetsConfigured(), sheetId: c.sheetId || process.env.GOOGLE_SHEET_ID || null, registers: REGISTERS, logs };
});

export const POST = api("sheets.sync", async (ctx) => {
  const b = await body<{ registers?: string[] }>(ctx.req);
  if (!sheetsConfigured()) throw new HttpError(400, "Google service account is not set in .env (GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY)");
  const c = await prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId } });
  const sheetId = c.sheetId || process.env.GOOGLE_SHEET_ID;
  if (!sheetId) throw new HttpError(400, "Set the Google Sheet ID in Settings");
  const regs = (b.registers?.length ? b.registers : [...REGISTERS]).filter((r): r is Register => (REGISTERS as readonly string[]).includes(r));
  const results = await syncToSheets(ctx.companyId, sheetId, regs);
  await audit(ctx, "SYNC", "GoogleSheets", sheetId, { results: results.map((r) => `${r.register}:${r.ok ? r.rows : "failed"}`) });
  return { results };
});

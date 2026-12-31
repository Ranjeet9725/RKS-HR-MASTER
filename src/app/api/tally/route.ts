import { api, body, fileResponse } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit, notifyAdmins } from "@/lib/audit";
import { envelope, postVouchers, prepareVouchers } from "@/lib/tally";
import { HttpError, monthLabel } from "@/lib/util";

export const GET = api("tally.view", async ({ req, companyId }) => {
  const sp = req.nextUrl.searchParams;
  const id = sp.get("id");
  if (id) {
    const v = await prisma.tallyVoucher.findFirst({ where: { id, companyId } });
    if (!v) throw new HttpError(404, "Voucher not found");
    const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
    return { ...v, fullXml: envelope(c.tallyCompanyName, [v.xml]) };
  }
  const status = sp.get("status");
  const year = Number(sp.get("year"));
  const month = Number(sp.get("month"));
  const where = {
    companyId,
    ...(status ? { status } : {}),
    ...(year && month ? { date: { gte: new Date(Date.UTC(year, month - 1, 1)), lte: new Date(Date.UTC(year, month, 0)) } } : {}),
  };
  const rows = await prisma.tallyVoucher.findMany({ where, orderBy: [{ date: "asc" }, { voucherNumber: "asc" }], select: { id: true, kind: true, voucherType: true, voucherNumber: true, date: true, amount: true, narration: true, status: true, attempts: true, lastError: true, postedAt: true } });
  const counts = await prisma.tallyVoucher.groupBy({ by: ["status"], where: { companyId }, _count: true });
  return { rows, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) };
});

export const POST = api("tally.post", async (ctx) => {
  const b = await body<{ action: string; year?: number; month?: number; ids?: string[]; confirm?: string; id?: string }>(ctx.req);
  if (b.action === "prepare") {
    if (!b.year || !b.month) throw new HttpError(400, "Select month");
    const r = await prepareVouchers(ctx.companyId, b.year, b.month);
    await audit(ctx, "PREPARE", "TallyVoucher", null, { period: monthLabel(b.year, b.month), created: r.created.length });
    return r;
  }
  if (b.action === "export") {
    const ids = b.ids || [];
    if (!ids.length) throw new HttpError(400, "Select vouchers");
    const vs = await prisma.tallyVoucher.findMany({ where: { companyId: ctx.companyId, id: { in: ids } }, orderBy: { date: "asc" } });
    const c = await prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId } });
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n` + envelope(c.tallyCompanyName, vs.map((v) => v.xml));
    await prisma.tallyVoucher.updateMany({ where: { id: { in: vs.filter((v) => v.status === "PENDING" || v.status === "FAILED").map((v) => v.id) } }, data: { status: "EXPORTED" } });
    await audit(ctx, "EXPORT_XML", "TallyVoucher", null, { count: vs.length });
    return fileResponse(xml, `Tally_Vouchers_${new Date().toISOString().slice(0, 10)}.xml`, "application/xml");
  }
  if (b.action === "post") {
    if (b.confirm !== "POST") throw new HttpError(400, 'Type POST to confirm posting to TallyPrime');
    const ids = b.ids || [];
    if (!ids.length) throw new HttpError(400, "Select vouchers");
    const results = await postVouchers(ctx.companyId, ids, ctx.user.id);
    const failed = results.filter((r) => !r.ok).length;
    await audit(ctx, "POST_TALLY", "TallyVoucher", null, { posted: results.length - failed, failed });
    if (failed) await notifyAdmins(ctx.companyId, "Tally posting errors", `${failed} voucher(s) failed. Open Tally page to see errors and retry.`, "/tally", ["SUPER_ADMIN", "ACCOUNTANT"]);
    return { results };
  }
  if (b.action === "mark-pending") {
    // after an exported file was NOT imported, allow posting again
    const v = await prisma.tallyVoucher.findFirst({ where: { id: String(b.id), companyId: ctx.companyId } });
    if (!v) throw new HttpError(404, "Voucher not found");
    if (v.status === "POSTED") throw new HttpError(400, "Posted vouchers cannot be reset");
    await prisma.tallyVoucher.update({ where: { id: v.id }, data: { status: "PENDING" } });
    await audit(ctx, "RESET", "TallyVoucher", v.id, { number: v.voucherNumber });
    return { ok: true };
  }
  if (b.action === "delete") {
    const v = await prisma.tallyVoucher.findFirst({ where: { id: String(b.id), companyId: ctx.companyId } });
    if (!v) throw new HttpError(404, "Voucher not found");
    if (v.status === "POSTED") throw new HttpError(400, "Posted vouchers cannot be deleted here. Delete in TallyPrime if needed.");
    await prisma.tallyVoucher.delete({ where: { id: v.id } });
    await audit(ctx, "DELETE", "TallyVoucher", v.id, { number: v.voucherNumber });
    return { ok: true };
  }
  throw new HttpError(400, "Unknown action");
});

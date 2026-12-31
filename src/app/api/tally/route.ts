import { api, body, fileResponse } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit, notifyAdmins } from "@/lib/audit";
import { connectorStatus, envelope, hashConnectorKey, newConnectorKey, postVouchers, prepareVouchers } from "@/lib/tally";
import { HttpError, monthLabel } from "@/lib/util";
import { Prisma } from "@prisma/client";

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
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  return { rows, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])), connector: connectorStatus(company) };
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
  if (b.action === "connector-key" || b.action === "connector-revoke") {
    // only the Super Admin makes / removes the key of the program that posts into Tally
    if (ctx.user.role !== "SUPER_ADMIN") throw new HttpError(403, "Only the Super Admin can make or remove the Tally Connector key");
    if (b.action === "connector-revoke") {
      await prisma.company.update({ where: { id: ctx.companyId }, data: { tallyConnectorHash: null, tallyConnectorSeenAt: null, tallyConnectorInfo: Prisma.DbNull } });
      await prisma.tallyVoucher.updateMany({ where: { companyId: ctx.companyId, status: { in: ["QUEUED", "SENDING"] } }, data: { status: "PENDING" } });
      await audit(ctx, "REVOKE", "TallyConnector", null, {});
      return { ok: true };
    }
    const key = newConnectorKey();
    await prisma.company.update({ where: { id: ctx.companyId }, data: { tallyConnectorHash: hashConnectorKey(key), tallyConnectorSeenAt: null, tallyConnectorInfo: Prisma.DbNull } });
    await audit(ctx, "NEW_KEY", "TallyConnector", null, {});
    return { key }; // shown once; only its hash is stored
  }
  if (b.action === "queue") {
    // "Send to Tally" through the connector: vouchers wait until the connector on the Tally laptop picks them up
    if (b.confirm !== "SEND") throw new HttpError(400, "Type SEND to confirm sending to TallyPrime");
    const ids = b.ids || [];
    if (!ids.length) throw new HttpError(400, "Select vouchers");
    const c = await prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId } });
    if (!c.tallyConnectorHash) throw new HttpError(400, "Tally Connector is not set up yet. Make a connector key first.");
    const r = await prisma.tallyVoucher.updateMany({ where: { companyId: ctx.companyId, id: { in: ids }, status: { in: ["PENDING", "EXPORTED", "FAILED"] } }, data: { status: "QUEUED" } });
    await audit(ctx, "QUEUE_TALLY", "TallyVoucher", null, { count: r.count });
    return { queued: r.count };
  }
  if (b.action === "mark-pending") {
    // after an exported file was NOT imported, allow posting again
    const v = await prisma.tallyVoucher.findFirst({ where: { id: String(b.id), companyId: ctx.companyId } });
    if (!v) throw new HttpError(404, "Voucher not found");
    if (v.status === "POSTED") throw new HttpError(400, "Posted vouchers cannot be reset");
    // SENDING = the connector has it right now; reset only if it is stuck (connector closed while sending)
    await prisma.tallyVoucher.update({ where: { id: v.id }, data: { status: "PENDING" } });
    await audit(ctx, "RESET", "TallyVoucher", v.id, { number: v.voucherNumber });
    return { ok: true };
  }
  if (b.action === "delete") {
    const v = await prisma.tallyVoucher.findFirst({ where: { id: String(b.id), companyId: ctx.companyId } });
    if (!v) throw new HttpError(404, "Voucher not found");
    if (v.status === "POSTED") throw new HttpError(400, "Posted vouchers cannot be deleted here. Delete in TallyPrime if needed.");
    if (v.status === "SENDING") throw new HttpError(400, "The Tally Connector is sending this voucher right now. Wait for the result.");
    await prisma.tallyVoucher.delete({ where: { id: v.id } });
    await audit(ctx, "DELETE", "TallyVoucher", v.id, { number: v.voucherNumber });
    return { ok: true };
  }
  throw new HttpError(400, "Unknown action");
});

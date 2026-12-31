// TallyPrime XML integration. Vouchers are prepared from payroll data, previewed, then either
// exported as an XML file (default, dry run) or posted to a TallyPrime HTTP server after explicit confirmation.
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./db";
import { nextCounter } from "./audit";
import { HttpError, monthLabel, num, round2 } from "./util";

export const LEDGER_KEYS: Record<string, { label: string; default: string }> = {
  SALARY_EXPENSE: { label: "Salary expense (Dr on salary)", default: "Salary & Wages" },
  SALARY_PAYABLE: { label: "Salary payable (staff dues)", default: "Salary Payable" },
  STAFF_ADVANCE: { label: "Staff advances & loans", default: "Staff Advances" },
  OTHER_DEDUCTION: { label: "Other deductions recovered", default: "Other Deductions Recovered" },
  CASH: { label: "Cash", default: "Cash" },
  BANK: { label: "Bank (BANK mode)", default: "Bank Account" },
  UPI: { label: "UPI receipts/payments", default: "Bank Account" },
  CHEQUE: { label: "Cheque", default: "Bank Account" },
};

export const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const tDate = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");

export interface Entry {
  ledger: string;
  amount: number;
  dr: boolean;
}

export function voucherXml(v: { voucherType: string; date: Date; number: string; narration: string; entries: Entry[]; remoteId: string }) {
  const dr = round2(v.entries.filter((e) => e.dr).reduce((s, e) => s + e.amount, 0));
  const cr = round2(v.entries.filter((e) => !e.dr).reduce((s, e) => s + e.amount, 0));
  if (dr !== cr) throw new Error(`Voucher not balanced: Dr ${dr} vs Cr ${cr}`);
  if (v.entries.some((e) => !e.ledger.trim())) throw new Error("A ledger name is empty - check ledger mapping");
  const lines = v.entries
    .filter((e) => e.amount > 0)
    .map(
      (e) =>
        `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xmlEsc(e.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${e.dr ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${(e.dr ? -e.amount : e.amount).toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`,
    )
    .join("");
  return `<VOUCHER REMOTEID="${xmlEsc(v.remoteId)}" VCHTYPE="${xmlEsc(v.voucherType)}" ACTION="Create"><DATE>${tDate(v.date)}</DATE><VOUCHERTYPENAME>${xmlEsc(v.voucherType)}</VOUCHERTYPENAME><VOUCHERNUMBER>${xmlEsc(v.number)}</VOUCHERNUMBER><NARRATION>${xmlEsc(v.narration)}</NARRATION>${lines}</VOUCHER>`;
}

export function envelope(tallyCompany: string | null | undefined, vouchers: string[]) {
  const sv = tallyCompany ? `<STATICVARIABLES><SVCURRENTCOMPANY>${xmlEsc(tallyCompany)}</SVCURRENTCOMPANY></STATICVARIABLES>` : "";
  return `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>${sv}</REQUESTDESC><REQUESTDATA>${vouchers
    .map((v) => `<TALLYMESSAGE xmlns:UDF="TallyUDF">${v}</TALLYMESSAGE>`)
    .join("")}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

/** Parse TallyPrime import response */
export function parseTallyResponse(text: string) {
  const get = (tag: string) => Number((text.match(new RegExp(`<${tag}>(\\d+)</${tag}>`)) || [])[1] || 0);
  const lineErrors = [...text.matchAll(/<LINEERROR>([\s\S]*?)<\/LINEERROR>/g)].map((m) => m[1].trim());
  const created = get("CREATED"), altered = get("ALTERED"), errors = get("ERRORS"), exceptions = get("EXCEPTIONS");
  const ok = errors === 0 && exceptions === 0 && lineErrors.length === 0 && created + altered > 0;
  return { ok, created, altered, errors, exceptions, lineErrors };
}

export async function ledgerMap(companyId: string) {
  const rows = await prisma.tallyLedgerMap.findMany({ where: { companyId } });
  const m: Record<string, string> = {};
  for (const k of Object.keys(LEDGER_KEYS)) m[k] = rows.find((r) => r.key === k)?.ledgerName ?? LEDGER_KEYS[k].default;
  return m;
}

/** Creates voucher rows for every payroll source that has none yet (duplicates are blocked by a unique key). */
export async function prepareVouchers(companyId: string, year: number, month: number) {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const L = await ledgerMap(companyId);
  const from = new Date(Date.UTC(year, month - 1, 1));
  const to = new Date(Date.UTC(year, month, 0));
  const existing = new Set((await prisma.tallyVoucher.findMany({ where: { companyId }, select: { kind: true, sourceType: true, sourceId: true } })).map((v) => `${v.kind}|${v.sourceType}|${v.sourceId}`));
  const has = (k: string, t: string, id: string) => existing.has(`${k}|${t}|${id}`);
  const created: string[] = [];

  async function add(kind: string, sourceType: string, sourceId: string, voucherType: string, date: Date, narration: string, entries: Entry[]) {
    if (has(kind, sourceType, sourceId)) return;
    const amount = round2(entries.filter((e) => e.dr).reduce((s, e) => s + e.amount, 0));
    if (amount <= 0) return;
    await prisma.$transaction(async (tx) => {
      const n = await nextCounter(tx, companyId, `TALLY_${kind}`);
      const number = `${company.code}/${kind.slice(0, 3)}/${String(n).padStart(5, "0")}`;
      const xml = voucherXml({ voucherType, date, number, narration, entries, remoteId: `RKSHR-${companyId}-${kind}-${sourceId}` });
      await tx.tallyVoucher.create({ data: { companyId, kind, sourceType, sourceId, voucherType, voucherNumber: number, date, amount, narration, xml } });
    });
    created.push(`${kind} ${narration}`);
  }

  const slips = await prisma.payslip.findMany({ where: { companyId, year, month }, include: { staff: true } });
  for (const p of slips) {
    const who = `${p.staff.name} (${p.staff.staffCode})`;
    const earned = round2(num(p.grossEarnings) - num(p.leaveDeduction));
    await add("SALARY", "PAYSLIP", p.id, "Journal", to, `Salary ${monthLabel(year, month)} - ${who}`, [
      { ledger: L.SALARY_EXPENSE, amount: earned, dr: true },
      { ledger: L.SALARY_PAYABLE, amount: earned, dr: false },
    ]);
    const rec = round2(num(p.advanceDeduction) + num(p.loanDeduction));
    const other = round2(num(p.otherDeduction) + num(p.lateDeduction));
    if (rec + other > 0)
      await add("DEDUCTION", "PAYSLIP", p.id, "Journal", to, `Salary deductions ${monthLabel(year, month)} - ${who} (advance/loan ${rec}, other ${other})`, [
        { ledger: L.SALARY_PAYABLE, amount: round2(rec + other), dr: true },
        { ledger: L.STAFF_ADVANCE, amount: rec, dr: false },
        { ledger: L.OTHER_DEDUCTION, amount: other, dr: false },
      ]);
  }
  const pays = await prisma.salaryPayment.findMany({ where: { companyId, date: { gte: from, lte: to } }, include: { staff: true, payslip: true } });
  for (const p of pays)
    await add("PAYMENT", "PAYMENT", p.id, "Payment", p.date, `Salary paid ${monthLabel(p.payslip.year, p.payslip.month)} - ${p.staff.name} (${p.staff.staffCode})${p.reference ? " Ref " + p.reference : ""}`, [
      { ledger: L.SALARY_PAYABLE, amount: num(p.amount), dr: true },
      { ledger: L[p.mode] ?? L.CASH, amount: num(p.amount), dr: false },
    ]);
  const advs = await prisma.staffAdvance.findMany({ where: { companyId, date: { gte: from, lte: to } }, include: { staff: true } });
  for (const a of advs)
    await add("ADVANCE", "ADVANCE", a.id, "Payment", a.date, `${a.type === "LOAN" ? "Loan" : "Advance"} to ${a.staff.name} (${a.staff.staffCode})${a.remarks ? " - " + a.remarks : ""}`, [
      { ledger: L.STAFF_ADVANCE, amount: num(a.amount), dr: true },
      { ledger: L[a.mode] ?? L.CASH, amount: num(a.amount), dr: false },
    ]);
  return { created };
}

/** Real posting is allowed only when: env TALLY_ALLOW_LIVE=true, company live switch on, a URL is set. */
export function liveAllowed(company: { tallyLiveEnabled: boolean; tallyUrl: string | null }) {
  if (process.env.TALLY_ALLOW_LIVE !== "true") return "Live posting is disabled on this server (set TALLY_ALLOW_LIVE=true in .env to allow it).";
  if (!company.tallyLiveEnabled) return "Live posting is switched off in Tally settings. Use Export XML (dry run).";
  if (!company.tallyUrl) return "Tally URL is not set.";
  return null;
}

export async function postVouchers(companyId: string, ids: string[], userId: string) {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const block = liveAllowed(company);
  if (block) throw new HttpError(400, block);
  const vouchers = await prisma.tallyVoucher.findMany({ where: { companyId, id: { in: ids } }, orderBy: { date: "asc" } });
  const results: { id: string; number: string; ok: boolean; message: string }[] = [];
  for (const v of vouchers) {
    if (v.status === "POSTED") {
      results.push({ id: v.id, number: v.voucherNumber, ok: false, message: "Already posted - skipped (duplicate prevention)" });
      continue;
    }
    if (v.status === "QUEUED" || v.status === "SENDING") {
      results.push({ id: v.id, number: v.voucherNumber, ok: false, message: "Waiting for the Tally Connector - skipped (duplicate prevention)" });
      continue;
    }
    try {
      const res = await fetch(company.tallyUrl!, { method: "POST", headers: { "Content-Type": "text/xml" }, body: envelope(company.tallyCompanyName, [v.xml]), signal: AbortSignal.timeout(20000) });
      const text = await res.text();
      const r = parseTallyResponse(text);
      if (!res.ok || !r.ok) throw new Error(r.lineErrors.join("; ") || `Tally rejected the voucher (HTTP ${res.status}, created ${r.created}, errors ${r.errors})`);
      await prisma.tallyVoucher.update({ where: { id: v.id }, data: { status: "POSTED", attempts: { increment: 1 }, lastError: null, response: text.slice(0, 2000), postedAt: new Date(), postedById: userId } });
      results.push({ id: v.id, number: v.voucherNumber, ok: true, message: "Posted" });
    } catch (e) {
      const msg = (e as Error).name === "TimeoutError" ? "Tally did not answer (timeout). Is TallyPrime open with HTTP server enabled?" : (e as Error).message;
      await prisma.tallyVoucher.update({ where: { id: v.id }, data: { status: "FAILED", attempts: { increment: 1 }, lastError: msg.slice(0, 1000) } });
      results.push({ id: v.id, number: v.voucherNumber, ok: false, message: msg });
    }
  }
  return results;
}

// ---------------- Tally Connector (program on the Tally PC / laptop) ----------------
// The website (e.g. on Vercel) cannot reach a TallyPrime inside the office network. The connector runs next to
// TallyPrime, asks this site every few seconds for vouchers the user has queued ("Send to Tally"), posts them to the
// local TallyPrime and reports Tally's answer back. Nothing goes to Tally unless a person queued it.
export const CONNECTOR_ONLINE_MS = 2 * 60 * 1000;

export function hashConnectorKey(key: string) {
  return createHash("sha256").update(key.trim()).digest("hex");
}

export function newConnectorKey() {
  return "rkstc_" + randomBytes(24).toString("base64url");
}

export async function companyForConnector(key: string | null) {
  if (!key || !key.startsWith("rkstc_")) throw new HttpError(401, "Connector key missing or wrong");
  const c = await prisma.company.findUnique({ where: { tallyConnectorHash: hashConnectorKey(key) } });
  if (!c) throw new HttpError(401, "Connector key is not valid (maybe a new key was made on the website)");
  return c;
}

export type ConnectorInfo = { tallyOk?: boolean; tallyUrl?: string; companies?: string[]; error?: string; version?: string; computer?: string };

export function connectorStatus(c: { tallyConnectorHash: string | null; tallyConnectorSeenAt: Date | null; tallyConnectorInfo: unknown; tallyCompanyName: string | null }) {
  const info = (c.tallyConnectorInfo ?? {}) as ConnectorInfo;
  const online = !!c.tallyConnectorSeenAt && Date.now() - c.tallyConnectorSeenAt.getTime() < CONNECTOR_ONLINE_MS;
  const companies = Array.isArray(info.companies) ? info.companies.map(String).slice(0, 50) : [];
  const want = c.tallyCompanyName?.trim();
  const companyOpen = !want ? null : companies.some((n) => n.trim().toLowerCase() === want.toLowerCase());
  return {
    configured: !!c.tallyConnectorHash,
    online,
    seenAt: c.tallyConnectorSeenAt,
    tallyOk: online && !!info.tallyOk,
    tallyUrl: info.tallyUrl ?? null,
    companies,
    companyName: want || null,
    companyOpen,
    error: info.error ?? null,
    computer: info.computer ?? null,
    version: info.version ?? null,
  };
}

/** Connector check-in: saves its report and hands out up to 10 queued vouchers (marked SENDING so they go only once). */
export async function connectorPoll(companyId: string, info: ConnectorInfo) {
  const clean: ConnectorInfo = {
    tallyOk: !!info.tallyOk,
    tallyUrl: String(info.tallyUrl ?? "").slice(0, 200),
    companies: Array.isArray(info.companies) ? info.companies.map((x) => String(x).slice(0, 120)).slice(0, 50) : [],
    error: info.error ? String(info.error).slice(0, 300) : undefined,
    version: String(info.version ?? "").slice(0, 20),
    computer: String(info.computer ?? "").slice(0, 60),
  };
  const company = await prisma.company.update({ where: { id: companyId }, data: { tallyConnectorSeenAt: new Date(), tallyConnectorInfo: clean } });
  if (!clean.tallyOk) return { tallyCompany: company.tallyCompanyName, vouchers: [] };
  const queued = await prisma.tallyVoucher.findMany({ where: { companyId, status: "QUEUED" }, orderBy: [{ date: "asc" }, { voucherNumber: "asc" }], take: 10, select: { id: true } });
  if (!queued.length) return { tallyCompany: company.tallyCompanyName, vouchers: [] };
  await prisma.tallyVoucher.updateMany({ where: { id: { in: queued.map((q) => q.id) }, status: "QUEUED" }, data: { status: "SENDING" } });
  const vs = await prisma.tallyVoucher.findMany({ where: { id: { in: queued.map((q) => q.id) }, status: "SENDING" }, orderBy: [{ date: "asc" }, { voucherNumber: "asc" }] });
  return {
    tallyCompany: company.tallyCompanyName,
    vouchers: vs.map((v) => ({ id: v.id, number: v.voucherNumber, amount: num(v.amount), xml: envelope(company.tallyCompanyName, [v.xml]) })),
  };
}

/** Connector result: Tally's raw answer is checked again here; only a clean "created" answer marks a voucher POSTED. */
export async function connectorResults(companyId: string, results: { id: string; response?: string | null; error?: string | null }[]) {
  const out: { id: string; number: string; ok: boolean; message: string }[] = [];
  for (const r of results.slice(0, 50)) {
    const v = await prisma.tallyVoucher.findFirst({ where: { id: String(r.id), companyId } });
    if (!v || v.status !== "SENDING") continue;
    const text = String(r.response ?? "");
    const parsed = text ? parseTallyResponse(text) : null;
    const ok = !r.error && !!parsed?.ok;
    const msg = ok
      ? "Posted"
      : r.error
        ? String(r.error).slice(0, 500)
        : parsed?.lineErrors.join("; ") || `Tally did not create the voucher (created ${parsed?.created ?? 0}, errors ${parsed?.errors ?? 0})`;
    await prisma.tallyVoucher.update({
      where: { id: v.id },
      data: ok
        ? { status: "POSTED", attempts: { increment: 1 }, lastError: null, response: text.slice(0, 2000), postedAt: new Date() }
        : { status: "FAILED", attempts: { increment: 1 }, lastError: msg.slice(0, 1000), response: text.slice(0, 2000) || null },
    });
    out.push({ id: v.id, number: v.voucherNumber, ok, message: msg });
  }
  return out;
}
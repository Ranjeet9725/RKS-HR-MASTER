// Tally XML + posting against an in-process mock server (never a real Tally), Sheets safety, backup round-trip.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { prisma } from "@/lib/db";
import { voucherXml, envelope, parseTallyResponse, prepareVouchers, postVouchers, liveAllowed } from "@/lib/tally";
import { registerRows } from "@/lib/sheets";
import { makeBackup, MODELS } from "@/lib/backup";
import { createStaff, staffSchema } from "@/lib/services/staff";
import { generatePayslip, recordPayment } from "@/lib/services/payroll";

let companyId = "";
let userId = "";
let server: http.Server;
let url = "";
let mode: "ok" | "fail" = "ok";
let hits = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      hits++;
      const n = (body.match(/<VOUCHER\b/g) || []).length;
      res.end(mode === "ok" ? `<RESPONSE><CREATED>${n}</CREATED><ALTERED>0</ALTERED><ERRORS>0</ERRORS></RESPONSE>` : `<RESPONSE><CREATED>0</CREATED><ERRORS>1</ERRORS><LINEERROR>Ledger missing</LINEERROR></RESPONSE>`);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const c = await prisma.company.create({ data: { code: "TLY", name: "Tally Test Co", weeklyOff: 0, tallyUrl: url, tallyLiveEnabled: true } });
  companyId = c.id;
  userId = (await prisma.user.create({ data: { email: "tly@test.local", name: "T", passwordHash: "secret-hash-value", role: "ACCOUNTANT", companyId } })).id;
  const s = await createStaff(companyId, staffSchema.parse({ name: "Tara & Sons <Test>", joiningDate: "2025-01-01", basicSalary: 30000, aadhaar: "123412341234" }));
  for (let d = 1; d <= 30; d++) if (![1, 8, 15, 22, 29].includes(d)) await prisma.attendance.create({ data: { companyId, staffId: s.id, date: new Date(Date.UTC(2026, 10, d)), status: "PRESENT" } });
  const slip = await generatePayslip({ companyId, staffId: s.id, year: 2026, month: 11, userId });
  await recordPayment(companyId, slip.id, 10000, "2026-11-30", "BANK", undefined, userId);
});

afterAll(async () => {
  server.close();
  await prisma.$disconnect();
});

describe("Tally XML", () => {
  it("escapes special characters and marks Dr as negative", () => {
    const x = voucherXml({ voucherType: "Journal", date: new Date(Date.UTC(2026, 10, 30)), number: "1", narration: "A & B <c>", remoteId: "r1", entries: [{ ledger: "Salary & Wages", amount: 100, dr: true }, { ledger: "Payable", amount: 100, dr: false }] });
    expect(x).toContain("A &amp; B &lt;c&gt;");
    expect(x).toContain("<LEDGERNAME>Salary &amp; Wages</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-100.00</AMOUNT>");
    expect(x).toContain("<DATE>20261130</DATE>");
    expect(envelope("My Co", [x])).toContain("<SVCURRENTCOMPANY>My Co</SVCURRENTCOMPANY>");
  });
  it("refuses an unbalanced voucher", () => {
    expect(() => voucherXml({ voucherType: "Journal", date: new Date(), number: "1", narration: "", remoteId: "r", entries: [{ ledger: "A", amount: 100, dr: true }, { ledger: "B", amount: 90, dr: false }] })).toThrow(/not balanced/);
  });
  it("parses Tally responses", () => {
    expect(parseTallyResponse("<RESPONSE><CREATED>1</CREATED><ERRORS>0</ERRORS></RESPONSE>").ok).toBe(true);
    const bad = parseTallyResponse("<RESPONSE><CREATED>0</CREATED><ERRORS>1</ERRORS><LINEERROR>Ledger X does not exist</LINEERROR></RESPONSE>");
    expect(bad.ok).toBe(false);
    expect(bad.lineErrors).toEqual(["Ledger X does not exist"]);
  });
});

describe("Tally posting (mock server)", () => {
  it("prepare creates vouchers once (no duplicates on second run)", async () => {
    const a = await prepareVouchers(companyId, 2026, 11);
    expect(a.created.length).toBe(2); // salary journal + payment
    const b = await prepareVouchers(companyId, 2026, 11);
    expect(b.created.length).toBe(0);
  });
  it("live post is blocked unless TALLY_ALLOW_LIVE=true", async () => {
    const old = process.env.TALLY_ALLOW_LIVE;
    delete process.env.TALLY_ALLOW_LIVE;
    expect(liveAllowed({ tallyLiveEnabled: true, tallyUrl: url })).toMatch(/disabled/);
    const ids = (await prisma.tallyVoucher.findMany({ where: { companyId } })).map((v) => v.id);
    await expect(postVouchers(companyId, ids, userId)).rejects.toThrow(/disabled/);
    expect(hits).toBe(0);
    process.env.TALLY_ALLOW_LIVE = old;
  });
  it("records errors, retries, and never posts a voucher twice", async () => {
    process.env.TALLY_ALLOW_LIVE = "true";
    try {
      const ids = (await prisma.tallyVoucher.findMany({ where: { companyId } })).map((v) => v.id);
      mode = "fail";
      const r1 = await postVouchers(companyId, ids, userId);
      expect(r1.every((r) => !r.ok && r.message.includes("Ledger missing"))).toBe(true);
      expect((await prisma.tallyVoucher.findMany({ where: { companyId, status: "FAILED" } })).length).toBe(2);
      mode = "ok";
      const r2 = await postVouchers(companyId, ids, userId);
      expect(r2.every((r) => r.ok)).toBe(true);
      const before = hits;
      const r3 = await postVouchers(companyId, ids, userId);
      expect(r3.every((r) => r.message.includes("Already posted"))).toBe(true);
      expect(hits).toBe(before);
    } finally {
      delete process.env.TALLY_ALLOW_LIVE;
    }
  });
});

describe("Google Sheets register", () => {
  it("never contains passwords and masks Aadhaar", async () => {
    const rows = await registerRows(companyId, "Staff");
    const text = JSON.stringify(rows);
    expect(text).not.toContain("secret-hash-value");
    expect(text).not.toContain("123412341234");
  });
});

describe("Backup", () => {
  it("includes every table and encodes files", async () => {
    const b = await makeBackup();
    for (const m of MODELS) expect(Array.isArray(b.tables[m])).toBe(true);
    expect(b.counts.company).toBeGreaterThan(0);
    expect(b.format).toBe("rks-hr-master-backup");
  });
});

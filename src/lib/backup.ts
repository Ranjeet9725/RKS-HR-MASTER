// Full database backup to JSON and restore from it. Files (documents) are kept as base64.
import { Prisma } from "@prisma/client";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { prisma } from "./db";
import { HttpError } from "./util";

// parents before children (restore inserts in this order, deletes in reverse)
export const MODELS = [
  "company", "rolePermission", "counter", "department", "shift", "staffGroup", "contractor", "staff", "user", "loginHistory",
  "staffDocument", "holiday", "leaveType", "leaveAllocation", "leaveApplication", "attendance", "staffAdvance", "payslip",
  "salaryPayment", "ledgerEntry", "notification", "auditLog", "syncLog", "tallyLedgerMap", "tallyVoucher", "whatsAppMessage",
  "sharedDocument", "letterTemplate", "issuedLetter", "otpRequest", "salaryRevision", "payAdjustment",
] as const;
type ModelName = (typeof MODELS)[number];
const BYTES: Partial<Record<ModelName, string[]>> = { staffDocument: ["data"], sharedDocument: ["data"] };
const JSONS: Partial<Record<ModelName, string[]>> = { auditLog: ["details"] };
const FORMAT = "rks-hr-master-backup";

type Delegate = { findMany: (a?: object) => Promise<Record<string, unknown>[]>; deleteMany: (a?: object) => Promise<unknown>; createMany: (a: { data: object[] }) => Promise<unknown> };
const model = (db: object, m: ModelName) => (db as Record<string, Delegate>)[m];

export async function makeBackup() {
  const tables: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};
  for (const m of MODELS) {
    const rows = await model(prisma, m).findMany();
    tables[m] = rows.map((r) => {
      const o: Record<string, unknown> = { ...r };
      for (const f of BYTES[m] || []) if (o[f]) o[f] = Buffer.from(o[f] as Uint8Array).toString("base64");
      return o;
    });
    counts[m] = rows.length;
  }
  return { format: FORMAT, version: 1, createdAt: new Date().toISOString(), counts, tables };
}

export async function saveBackupFile(label: string) {
  const data = await makeBackup();
  // on Vercel the app folder is read-only, so the safety copy goes to the temp folder there
  const dir = process.env.VERCEL ? path.join(os.tmpdir(), "backups") : path.join(process.cwd(), "backups");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${label}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  await writeFile(file, JSON.stringify(data));
  return file;
}

/** Replaces ALL data with the backup. A safety backup of the current data is written to ./backups first. */
export async function restoreBackup(json: unknown) {
  const b = json as { format?: string; tables?: Record<string, Record<string, unknown>[]> };
  if (!b || b.format !== FORMAT || !b.tables) throw new HttpError(400, "This is not an RKS HR MASTER backup file");
  if (!b.tables.company?.length) throw new HttpError(400, "Backup has no company data");
  if (!b.tables.user?.some((u) => u.role === "SUPER_ADMIN" && u.active)) throw new HttpError(400, "Backup has no active Super Admin - restoring it would lock everyone out");
  const safety = await saveBackupFile("pre-restore");
  await prisma.$transaction(
    async (tx) => {
      for (const m of [...MODELS].reverse()) await model(tx, m).deleteMany();
      for (const m of MODELS) {
        const rows = (b.tables![m] || []).map((r) => {
          const o: Record<string, unknown> = { ...r };
          for (const f of BYTES[m] || []) if (typeof o[f] === "string") o[f] = Buffer.from(o[f] as string, "base64");
          for (const f of JSONS[m] || []) if (o[f] === null || o[f] === undefined) o[f] = Prisma.DbNull;
          return o;
        });
        for (let i = 0; i < rows.length; i += 1000) await model(tx, m).createMany({ data: rows.slice(i, i + 1000) });
      }
    },
    { timeout: 300000, maxWait: 20000 },
  );
  return { safety, counts: Object.fromEntries(MODELS.map((m) => [m, b.tables![m]?.length ?? 0])) };
}

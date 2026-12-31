// Database tests (run against rks_hr_test): duplicate salary prevention, payments, ledger, advances, leave.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { generatePayslip, bulkGenerate, recordPayment, createAdvance, deletePayslip, outstandingFor } from "@/lib/services/payroll";
import { applyLeave, decideLeave, leaveBalances } from "@/lib/services/leave";
import { createStaff, staffSchema } from "@/lib/services/staff";
import { runningBalance } from "@/lib/payroll-calc";
import { num } from "@/lib/util";

let companyId = "";
let staffA = "";
let staffB = "";
let userId = "";
const D = (d: number) => new Date(Date.UTC(2026, 11, d));

async function markFullMonth(staffId: string) {
  for (let d = 1; d <= 31; d++) {
    if ([6, 13, 20, 27].includes(d)) continue;
    await prisma.attendance.create({ data: { companyId, staffId, date: D(d), status: "PRESENT" } });
  }
}

beforeAll(async () => {
  const c = await prisma.company.create({ data: { code: "TST", name: "Test Co", weeklyOff: 0 } });
  companyId = c.id;
  const u = await prisma.user.create({ data: { email: "t@test.local", name: "Tester", passwordHash: "x", role: "HR_ADMIN", companyId } });
  userId = u.id;
  const a = await createStaff(companyId, staffSchema.parse({ name: "Amit Test", joiningDate: "2025-01-01", basicSalary: 20000, hra: 5000, conveyance: 1000 }));
  const b = await createStaff(companyId, staffSchema.parse({ name: "Bina Test", joiningDate: "2025-01-01", basicSalary: 15000 }));
  staffA = a.id;
  staffB = b.id;
  await markFullMonth(staffA);
  await markFullMonth(staffB);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("staff master", () => {
  it("auto generates sequential staff IDs per company", async () => {
    const codes = (await prisma.staff.findMany({ where: { companyId }, orderBy: { staffCode: "asc" } })).map((s) => s.staffCode);
    expect(codes).toEqual(["TST-0001", "TST-0002"]);
  });
  it("rejects an invalid Aadhaar", () => {
    expect(() => staffSchema.parse({ name: "X Y", joiningDate: "2025-01-01", aadhaar: "1234" })).toThrow();
  });
});

describe("payroll duplicate prevention", () => {
  it("generates a salary once", async () => {
    const slip = await generatePayslip({ companyId, staffId: staffA, year: 2026, month: 12, userId });
    expect(num(slip.netSalary)).toBe(26000);
  });

  it("refuses a second salary for the same staff and month", async () => {
    await expect(generatePayslip({ companyId, staffId: staffA, year: 2026, month: 12 })).rejects.toThrow(/already generated/);
    expect(await prisma.payslip.count({ where: { staffId: staffA, year: 2026, month: 12 } })).toBe(1);
  });

  it("database unique constraint blocks duplicates even outside the service", async () => {
    const s = await prisma.payslip.findFirstOrThrow({ where: { staffId: staffA } });
    const { id, createdAt, ...rest } = s;
    void id; void createdAt;
    await expect(prisma.payslip.create({ data: rest })).rejects.toMatchObject({ code: "P2002" });
  });

  it("bulk generation skips staff already paid for the month and creates the rest", async () => {
    const r = await bulkGenerate(companyId, 2026, 12, userId);
    expect(r.created.map((c) => c.name)).toEqual(["Bina Test"]);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0].reason).toMatch(/already generated/i);
    const again = await bulkGenerate(companyId, 2026, 12, userId);
    expect(again.created).toHaveLength(0);
    expect(again.skipped).toHaveLength(2);
  });
});

describe("payments, ledger and advances", () => {
  it("partial then full payment updates status and blocks over-payment", async () => {
    const slip = await prisma.payslip.findFirstOrThrow({ where: { staffId: staffA, year: 2026, month: 12 } });
    await recordPayment(companyId, slip.id, 10000, "2027-01-02", "CASH");
    expect((await prisma.payslip.findUniqueOrThrow({ where: { id: slip.id } })).status).toBe("PARTIAL");
    await expect(recordPayment(companyId, slip.id, 20000, "2027-01-03", "CASH")).rejects.toThrow(/more than the balance/);
    await recordPayment(companyId, slip.id, 16000, "2027-01-03", "BANK", "NEFT-1");
    const done = await prisma.payslip.findUniqueOrThrow({ where: { id: slip.id } });
    expect(done.status).toBe("PAID");
    expect(num(done.paidAmount)).toBe(26000);
  });

  it("salary with payments cannot be deleted", async () => {
    const slip = await prisma.payslip.findFirstOrThrow({ where: { staffId: staffA, year: 2026, month: 12 } });
    await expect(deletePayslip(companyId, slip.id)).rejects.toThrow(/cannot be deleted/);
  });

  it("ledger running balance is zero after salary is fully paid", async () => {
    const rows = await prisma.ledgerEntry.findMany({ where: { staffId: staffA }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] });
    const bal = runningBalance(rows.map((r) => ({ debit: num(r.debit), credit: num(r.credit) })));
    expect(bal[bal.length - 1].balance).toBe(0);
  });

  it("advance is recovered from next month's salary and ledger balances out", async () => {
    await createAdvance(companyId, { staffId: staffB, type: "ADVANCE", date: "2027-01-05", amount: 3000 });
    expect((await outstandingFor(prisma, staffB)).advance).toBe(3000);
    for (let d = 1; d <= 31; d++) {
      const date = new Date(Date.UTC(2027, 0, d));
      if (date.getUTCDay() === 0) continue;
      await prisma.attendance.create({ data: { companyId, staffId: staffB, date, status: "PRESENT" } });
    }
    const slip = await generatePayslip({ companyId, staffId: staffB, year: 2027, month: 1 });
    expect(num(slip.advanceDeduction)).toBe(3000);
    expect(num(slip.netSalary)).toBe(12000);
    expect((await outstandingFor(prisma, staffB)).advance).toBe(0);
  });
});

describe("leave", () => {
  it("applies, blocks overlapping leave, approves and marks attendance, tracks balance", async () => {
    const cl = await prisma.leaveType.create({ data: { companyId, code: "CL", name: "Casual Leave", annualQuota: 6, paid: true } });
    const app = await applyLeave(companyId, { staffId: staffA, leaveTypeId: cl.id, fromDate: "2027-02-02", toDate: "2027-02-03", reason: "Family function" }, userId);
    expect(num(app.days)).toBe(2);
    await expect(
      applyLeave(companyId, { staffId: staffA, leaveTypeId: cl.id, fromDate: "2027-02-03", toDate: "2027-02-04", reason: "x" }, userId),
    ).rejects.toThrow(/already exists/);
    await decideLeave(companyId, app.id, "APPROVED", userId);
    const att = await prisma.attendance.findMany({ where: { leaveId: app.id } });
    expect(att.map((a) => a.status)).toEqual(["PAID_LEAVE", "PAID_LEAVE"]);
    const bal = (await leaveBalances(companyId, staffA, 2027)).find((b) => b.code === "CL")!;
    expect(bal.used).toBe(2);
    expect(bal.balance).toBe(4);
    await expect(
      applyLeave(companyId, { staffId: staffA, leaveTypeId: cl.id, fromDate: "2027-03-01", toDate: "2027-03-08", reason: "long" }, userId),
    ).rejects.toThrow(/Not enough/);
  });
});

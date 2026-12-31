// Staff self-service: own profile, attendance, salary slips, leave, ledger balance and letters only.
// GET ?year&month = overview.  POST {action:"apply", ...} = apply leave, {action:"cancel", id} = cancel own pending leave.
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit, notifyAdmins } from "@/lib/audit";
import { applyLeave, leaveBalances, decideLeave } from "@/lib/services/leave";
import { outstandingFor } from "@/lib/services/payroll";
import { rulesForStaff, rulesNote } from "@/lib/shifts";
import { waNotify } from "@/lib/whatsapp";
import { HttpError, dmy, maskAadhaar, monthEnd, monthStart, num, round2 } from "@/lib/util";

function ownStaffId(user: { staffId: string | null }) {
  if (!user.staffId) throw new HttpError(403, "This login is not linked to a staff record");
  return user.staffId;
}

export const GET = api(null, async ({ req, user, companyId }) => {
  const staffId = ownStaffId(user);
  const sp = req.nextUrl.searchParams;
  const now = new Date();
  const year = Number(sp.get("year")) || now.getFullYear();
  const month = Number(sp.get("month")) || now.getMonth() + 1;
  const from = monthStart(year, month), to = monthEnd(year, month);
  const s = await prisma.staff.findFirst({ where: { id: staffId, companyId }, include: { department: true, group: true, contractor: true } });
  if (!s) throw new HttpError(404, "Staff record not found");
  const [attendance, payslips, leaves, balances, ledger, letters, out, rules] = await Promise.all([
    prisma.attendance.findMany({ where: { staffId, date: { gte: from, lte: to } }, orderBy: { date: "asc" } }),
    prisma.payslip.findMany({ where: { staffId }, orderBy: [{ year: "desc" }, { month: "desc" }], take: 24, select: { id: true, year: true, month: true, payableDays: true, grossEarnings: true, totalDeductions: true, netSalary: true, paidAmount: true, status: true } }),
    prisma.leaveApplication.findMany({ where: { staffId }, orderBy: { fromDate: "desc" }, take: 30, include: { leaveType: { select: { name: true, code: true } } } }),
    leaveBalances(companyId, staffId, year),
    prisma.ledgerEntry.aggregate({ where: { staffId }, _sum: { credit: true, debit: true } }),
    prisma.issuedLetter.findMany({ where: { staffId, companyId }, orderBy: { date: "desc" }, select: { id: true, refNo: true, title: true, date: true } }),
    outstandingFor(prisma, staffId),
    rulesForStaff(staffId),
  ]);
  return {
    profile: {
      name: s.name, staffCode: s.staffCode, designation: s.designation, department: s.department?.name ?? null, group: s.group?.name ?? null, contractor: s.contractor?.name ?? null,
      phone: s.phone, joiningDate: s.joiningDate, aadhaar: maskAadhaar(s.aadhaar), bank: s.bankAccount ? `${s.bankName ?? ""} XXXX${s.bankAccount.slice(-4)}` : null,
      shift: rulesNote(rules, s.salaryType),
    },
    year, month,
    attendance: attendance.map((a) => ({ date: a.date, status: a.status, ot: num(a.otHours) })),
    payslips, leaves, balances, letters,
    balance: round2(num(ledger._sum.credit) - num(ledger._sum.debit)),
    outstanding: out,
  };
});

export const POST = api(null, async (ctx) => {
  const staffId = ownStaffId(ctx.user);
  const b = await body<{ action: string; id?: string; leaveTypeId: string; fromDate: string; toDate: string; halfDay?: boolean; reason: string }>(ctx.req);
  if (b.action === "cancel") {
    const app = await prisma.leaveApplication.findFirst({ where: { id: String(b.id), staffId } });
    if (!app) throw new HttpError(404, "Leave not found");
    if (app.status !== "PENDING") throw new HttpError(400, "Only a pending leave can be cancelled. Ask HR for an approved one.");
    await decideLeave(ctx.companyId, app.id, "CANCELLED", ctx.user.id, "Cancelled by staff");
    await audit(ctx, "CANCELLED", "Leave", app.id, { by: "staff" });
    return { ok: true };
  }
  if (!b.reason || String(b.reason).trim().length < 3) throw new HttpError(400, "Write a reason");
  const app = await applyLeave(ctx.companyId, { staffId, leaveTypeId: b.leaveTypeId, fromDate: b.fromDate, toDate: b.toDate, halfDay: b.halfDay, reason: String(b.reason).trim() }, ctx.user.id);
  await audit(ctx, "APPLY", "Leave", app.id, { staff: app.staff.staffCode, by: "staff" });
  await notifyAdmins(ctx.companyId, "New leave request", `${app.staff.name}: ${app.leaveType.name} ${dmy(app.fromDate)} to ${dmy(app.toDate)} (${app.days} days)`, "/leave");
  await waNotify(ctx.companyId, "LEAVE_APPLIED", `Leave request: ${app.staff.name} (${app.staff.staffCode}) - ${app.leaveType.name} ${dmy(app.fromDate)} to ${dmy(app.toDate)}, ${app.days} day(s). Reason: ${app.reason}`, { staffId, admins: true });
  return app;
});

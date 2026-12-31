import { prisma } from "../db";
import { rulesForStaff } from "../shifts";
import { HttpError, eachDay, num, parseDate, round2, dmy } from "../util";

export async function leaveBalances(companyId: string, staffId: string, year: number) {
  const [types, allocs, used] = await Promise.all([
    prisma.leaveType.findMany({ where: { companyId, active: true }, orderBy: { code: "asc" } }),
    prisma.leaveAllocation.findMany({ where: { staffId, year } }),
    prisma.leaveApplication.groupBy({
      by: ["leaveTypeId", "status"],
      where: { staffId, status: { in: ["APPROVED", "PENDING"] }, fromDate: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) } },
      _sum: { days: true },
    }),
  ]);
  return types.map((t) => {
    const alloc = allocs.find((a) => a.leaveTypeId === t.id);
    const allotted = alloc ? num(alloc.days) : num(t.annualQuota);
    const approved = num(used.find((u) => u.leaveTypeId === t.id && u.status === "APPROVED")?._sum.days);
    const pending = num(used.find((u) => u.leaveTypeId === t.id && u.status === "PENDING")?._sum.days);
    return { leaveTypeId: t.id, code: t.code, name: t.name, paid: t.paid, allotted, used: approved, pending, balance: round2(allotted - approved) };
  });
}

/** Working days in range (skips the staff's weekly offs from their shift rules, and holidays). */
export async function countLeaveDays(companyId: string, staffId: string, from: Date, to: Date, halfDay: boolean) {
  const offs = new Set((await rulesForStaff(staffId)).weeklyOffs);
  const hols = new Set((await prisma.holiday.findMany({ where: { companyId, date: { gte: from, lte: to } } })).map((h) => h.date.getTime()));
  const days = eachDay(from, to).filter((d) => !offs.has(d.getUTCDay()) && !hols.has(d.getTime()));
  if (halfDay) return { days: days.length ? 0.5 : 0, dates: days.slice(0, 1) };
  return { days: days.length, dates: days };
}

export async function applyLeave(companyId: string, input: { staffId: string; leaveTypeId: string; fromDate: string; toDate: string; halfDay?: boolean; reason: string }, appliedById: string) {
  const from = parseDate(input.fromDate);
  const to = parseDate(input.toDate);
  if (!from || !to) throw new HttpError(400, "Invalid dates");
  if (to < from) throw new HttpError(400, "To date is before from date");
  if (input.halfDay && from.getTime() !== to.getTime()) throw new HttpError(400, "Half day leave must be for a single date");
  if (from.getUTCFullYear() !== to.getUTCFullYear()) throw new HttpError(400, "Leave cannot cross a calendar year. Apply in two parts.");
  if (!input.reason?.trim()) throw new HttpError(400, "Reason is required");
  const staff = await prisma.staff.findFirst({ where: { id: input.staffId, companyId } });
  if (!staff) throw new HttpError(404, "Staff not found");
  const lt = await prisma.leaveType.findFirst({ where: { id: input.leaveTypeId, companyId, active: true } });
  if (!lt) throw new HttpError(404, "Leave type not found");
  const overlap = await prisma.leaveApplication.findFirst({
    where: { staffId: staff.id, status: { in: ["PENDING", "APPROVED"] }, fromDate: { lte: to }, toDate: { gte: from } },
  });
  if (overlap) throw new HttpError(409, `A leave from ${dmy(overlap.fromDate)} to ${dmy(overlap.toDate)} already exists for these dates`);
  const { days } = await countLeaveDays(companyId, input.staffId, from, to, !!input.halfDay);
  if (days <= 0) throw new HttpError(400, "Selected dates are only weekly off / holidays");
  if (lt.paid) {
    const bal = (await leaveBalances(companyId, staff.id, from.getUTCFullYear())).find((b) => b.leaveTypeId === lt.id);
    const avail = round2((bal?.balance ?? 0) - (bal?.pending ?? 0));
    if (days > avail) throw new HttpError(400, `Not enough ${lt.name} balance. Available: ${avail}, requested: ${days}`);
  }
  return prisma.leaveApplication.create({
    data: { companyId, staffId: staff.id, leaveTypeId: lt.id, fromDate: from, toDate: to, halfDay: !!input.halfDay, days, reason: input.reason.trim(), appliedById },
    include: { staff: true, leaveType: true },
  });
}

/** Approve -> marks attendance (paid/unpaid leave or half day) for the working dates. Reject/cancel -> clears those marks. */
export async function decideLeave(companyId: string, id: string, decision: "APPROVED" | "REJECTED" | "CANCELLED", userId: string, note?: string) {
  return prisma.$transaction(async (tx) => {
    const app = await tx.leaveApplication.findFirst({ where: { id, companyId }, include: { leaveType: true, staff: true } });
    if (!app) throw new HttpError(404, "Leave application not found");
    if (decision === "CANCELLED" ? app.status === "CANCELLED" || app.status === "REJECTED" : app.status !== "PENDING")
      throw new HttpError(400, `This leave is already ${app.status.toLowerCase()}`);
    if (decision === "APPROVED") {
      const locked = await tx.payslip.findFirst({
        where: { staffId: app.staffId, OR: eachMonth(app.fromDate, app.toDate).map(([y, m]) => ({ year: y, month: m })) },
      });
      if (locked) throw new HttpError(400, "Salary for this month is already generated. Delete that salary first to change attendance.");
      const { dates } = await countLeaveDays(companyId, app.staffId, app.fromDate, app.toDate, app.halfDay);
      // Half day: paid leave -> full day paid (half worked + half paid leave); unpaid -> HALF_DAY (half deducted)
      const status = app.halfDay ? (app.leaveType.paid ? "PRESENT" : "HALF_DAY") : app.leaveType.paid ? "PAID_LEAVE" : "UNPAID_LEAVE";
      for (const d of dates) {
        await tx.attendance.upsert({
          where: { staffId_date: { staffId: app.staffId, date: d } },
          create: { companyId, staffId: app.staffId, date: d, status, leaveId: app.id, remarks: `Leave: ${app.leaveType.code}` },
          update: { status, leaveId: app.id, otHours: 0, remarks: `Leave: ${app.leaveType.code}` },
        });
      }
    } else if (app.status === "APPROVED") {
      await tx.attendance.deleteMany({ where: { leaveId: app.id } });
    }
    return tx.leaveApplication.update({
      where: { id },
      data: { status: decision, decidedById: userId, decidedAt: new Date(), decisionNote: note },
      include: { staff: { include: { user: true } }, leaveType: true },
    });
  });
}

function eachMonth(from: Date, to: Date): [number, number][] {
  const out: [number, number][] = [];
  let y = from.getUTCFullYear(), m = from.getUTCMonth() + 1;
  while (y < to.getUTCFullYear() || (y === to.getUTCFullYear() && m <= to.getUTCMonth() + 1)) {
    out.push([y, m]);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}

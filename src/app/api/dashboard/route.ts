import { api } from "@/lib/api";
import { prisma } from "@/lib/db";
import { num, round2, todayUTC, MONTHS } from "@/lib/util";

export const GET = api("dashboard.view", async ({ companyId }) => {
  const today = todayUTC();
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth() + 1;
  const from14 = new Date(today.getTime() - 13 * 86400000);

  const [activeStaff, totalStaff, todayAtt, pendingLeaves, monthSlips, advGiven, advRecovered, byDept, att14, recentLeaves] = await Promise.all([
    prisma.staff.count({ where: { companyId, status: "ACTIVE" } }),
    prisma.staff.count({ where: { companyId } }),
    prisma.attendance.groupBy({ by: ["status"], where: { companyId, date: today }, _count: true }),
    prisma.leaveApplication.count({ where: { companyId, status: "PENDING" } }),
    prisma.payslip.aggregate({ where: { companyId, year: y, month: m }, _sum: { netSalary: true, paidAmount: true }, _count: true }),
    prisma.staffAdvance.aggregate({ where: { companyId }, _sum: { amount: true } }),
    prisma.payslip.aggregate({ where: { companyId }, _sum: { advanceDeduction: true, loanDeduction: true } }),
    prisma.staff.groupBy({ by: ["departmentId"], where: { companyId, status: "ACTIVE" }, _count: true }),
    prisma.attendance.groupBy({ by: ["date", "status"], where: { companyId, date: { gte: from14, lte: today } }, _count: true }),
    prisma.leaveApplication.findMany({ where: { companyId, status: "PENDING" }, include: { staff: true, leaveType: true }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);

  // last 6 months payroll
  const months: { y: number; m: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 });
  }
  const payroll = await prisma.payslip.groupBy({
    by: ["year", "month"],
    where: { companyId, OR: months.map((x) => ({ year: x.y, month: x.m })) },
    _sum: { netSalary: true, grossEarnings: true, paidAmount: true },
  });
  const depts = await prisma.department.findMany({ where: { companyId } });
  const cnt = (s: string) => todayAtt.find((a) => a.status === s)?._count ?? 0;
  const markedToday = todayAtt.reduce((s, a) => s + a._count, 0);

  const days: Record<string, unknown>[] = [];
  for (let t = from14.getTime(); t <= today.getTime(); t += 86400000) {
    const d = new Date(t);
    const key = d.toISOString().slice(0, 10);
    const row = att14.filter((a) => a.date.toISOString().slice(0, 10) === key);
    const g = (st: string[]) => row.filter((r) => st.includes(r.status)).reduce((s, r) => s + r._count, 0);
    days.push({ day: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`, present: g(["PRESENT"]), half: g(["HALF_DAY"]), absent: g(["ABSENT", "UNPAID_LEAVE"]), leave: g(["PAID_LEAVE"]) });
  }

  return {
    today: today.toISOString().slice(0, 10),
    kpi: {
      activeStaff,
      totalStaff,
      presentToday: cnt("PRESENT") + cnt("HALF_DAY"),
      absentToday: cnt("ABSENT") + cnt("UNPAID_LEAVE"),
      onLeaveToday: cnt("PAID_LEAVE"),
      unmarkedToday: Math.max(activeStaff - markedToday, 0),
      pendingLeaves,
      monthSlips: monthSlips._count,
      monthNet: num(monthSlips._sum.netSalary),
      monthPaid: num(monthSlips._sum.paidAmount),
      monthDue: round2(num(monthSlips._sum.netSalary) - num(monthSlips._sum.paidAmount)),
      advanceOutstanding: round2(num(advGiven._sum.amount) - num(advRecovered._sum.advanceDeduction) - num(advRecovered._sum.loanDeduction)),
    },
    payrollTrend: months.map((x) => {
      const p = payroll.find((r) => r.year === x.y && r.month === x.m);
      return { month: `${MONTHS[x.m - 1].slice(0, 3)} ${String(x.y).slice(2)}`, gross: num(p?._sum.grossEarnings), net: num(p?._sum.netSalary), paid: num(p?._sum.paidAmount) };
    }),
    deptHeadcount: byDept.map((d) => ({ name: depts.find((x) => x.id === d.departmentId)?.name ?? "No department", value: d._count })),
    attendance14: days,
    pendingLeaveList: recentLeaves.map((l) => ({ id: l.id, name: l.staff.name, type: l.leaveType.code, from: l.fromDate, to: l.toDate, days: num(l.days) })),
    month: `${MONTHS[m - 1]} ${y}`,
  };
});

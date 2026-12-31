import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { applyLeave } from "@/lib/services/leave";
import { audit, notifyAdmins } from "@/lib/audit";
import { HttpError, dmy } from "@/lib/util";
import { waNotify } from "@/lib/whatsapp";

export const GET = api("leave.view", async ({ req, companyId }) => {
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status");
  const staffId = sp.get("staffId");
  const year = Number(sp.get("year")) || new Date().getFullYear();
  return prisma.leaveApplication.findMany({
    where: {
      companyId,
      ...(status ? { status: status as never } : {}),
      ...(staffId ? { staffId } : {}),
      fromDate: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) },
    },
    include: { staff: { select: { id: true, name: true, staffCode: true } }, leaveType: { select: { code: true, name: true, paid: true } } },
    orderBy: [{ status: "asc" }, { fromDate: "desc" }],
    take: 500,
  });
});

/** Apply on behalf of a staff (HR/admin). Staff use /api/portal. */
export const POST = api(["leave.approve", "leave.view"], async (ctx) => {
  const b = await body<{ staffId: string; leaveTypeId: string; fromDate: string; toDate: string; halfDay?: boolean; reason: string }>(ctx.req);
  if (!b.staffId) throw new HttpError(400, "Select staff");
  const app = await applyLeave(ctx.companyId, b, ctx.user.id);
  await audit(ctx, "APPLY", "Leave", app.id, { staff: app.staff.staffCode, type: app.leaveType.code, from: b.fromDate, to: b.toDate });
  await notifyAdmins(ctx.companyId, "New leave request", `${app.staff.name}: ${app.leaveType.name} ${dmy(app.fromDate)} to ${dmy(app.toDate)} (${app.days} days)`, "/leave");
  await waNotify(ctx.companyId, "LEAVE_APPLIED", `Leave request: ${app.staff.name} (${app.staff.staffCode}) - ${app.leaveType.name} ${dmy(app.fromDate)} to ${dmy(app.toDate)}, ${app.days} day(s). Reason: ${app.reason}`, { staffId: app.staffId, admins: true });
  return app;
});

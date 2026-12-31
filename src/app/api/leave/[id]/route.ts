import { api, body, fileResponse } from "@/lib/api";
import { prisma } from "@/lib/db";
import { decideLeave } from "@/lib/services/leave";
import { audit, notifyUser } from "@/lib/audit";
import { HttpError, dmy } from "@/lib/util";
import { leaveFormPdf } from "@/lib/pdf";
import { waNotify } from "@/lib/whatsapp";

export const POST = api("leave.approve", async (ctx) => {
  const b = await body<{ decision: "APPROVED" | "REJECTED" | "CANCELLED"; note?: string }>(ctx.req);
  if (!["APPROVED", "REJECTED", "CANCELLED"].includes(b.decision)) throw new HttpError(400, "Invalid decision");
  const app = await decideLeave(ctx.companyId, ctx.params.id, b.decision, ctx.user.id, b.note);
  await audit(ctx, b.decision, "Leave", app.id, { staff: app.staff.staffCode, note: b.note });
  if (app.staff.user) await notifyUser(app.staff.user.id, ctx.companyId, `Leave ${b.decision.toLowerCase()}`, `${app.leaveType.name} ${dmy(app.fromDate)} to ${dmy(app.toDate)}${b.note ? " - " + b.note : ""}`, "/portal");
  await waNotify(ctx.companyId, "LEAVE_" + b.decision, `Leave ${b.decision.toLowerCase()}: ${app.staff.name} - ${app.leaveType.name} ${dmy(app.fromDate)} to ${dmy(app.toDate)}${b.note ? ". Note: " + b.note : ""}`, { staffId: app.staffId, admins: true });
  return app;
});

/** Leave application form PDF (admin, or the staff member for their own leave) */
export const GET = api(null, async ({ params, companyId, can, user }) => {
  const app = await prisma.leaveApplication.findFirst({ where: { id: params.id, companyId } });
  if (!app || (!can("leave.view") && app.staffId !== user.staffId)) throw new HttpError(404, "Leave not found");
  const pdf = await leaveFormPdf(app.id);
  return fileResponse(pdf, `Leave_${app.id}.pdf`, "application/pdf", true);
});

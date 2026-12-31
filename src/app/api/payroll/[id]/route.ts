import { api, body } from "@/lib/api";
import { deletePayslip, recordPayment } from "@/lib/services/payroll";
import { audit } from "@/lib/audit";
import { HttpError, monthLabel } from "@/lib/util";
import { waNotify } from "@/lib/whatsapp";

/** Record a payment against a salary */
export const POST = api("payroll.pay", async (ctx) => {
  const b = await body<{ amount: number; date: string; mode: string; reference?: string }>(ctx.req);
  if (!["CASH", "BANK", "UPI", "CHEQUE"].includes(b.mode)) throw new HttpError(400, "Choose payment mode");
  const pay = await recordPayment(ctx.companyId, ctx.params.id, Number(b.amount), b.date, b.mode, b.reference, ctx.user.id);
  await audit(ctx, "PAYMENT", "Payslip", ctx.params.id, { amount: Number(b.amount), mode: b.mode, date: b.date });
  await waNotify(ctx.companyId, "SALARY_PAID", `Salary payment received: Rs.${Number(b.amount).toFixed(2)} by ${b.mode} on ${b.date}${b.reference ? " (Ref " + b.reference + ")" : ""}.`, { staffId: pay.staffId });
  return pay;
});

export const DELETE = api("payroll.generate", async (ctx) => {
  const slip = await deletePayslip(ctx.companyId, ctx.params.id);
  await audit(ctx, "DELETE", "Payslip", slip.id, { staffId: slip.staffId, period: monthLabel(slip.year, slip.month) });
  return { ok: true };
});

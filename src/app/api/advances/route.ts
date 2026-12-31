import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { createAdvance, deleteAdvance, outstandingFor } from "@/lib/services/payroll";
import { audit } from "@/lib/audit";
import { waNotify } from "@/lib/whatsapp";

export const GET = api(["advance.edit", "payroll.view"], async ({ req, companyId }) => {
  const staffId = req.nextUrl.searchParams.get("staffId");
  const rows = await prisma.staffAdvance.findMany({
    where: { companyId, ...(staffId ? { staffId } : {}) },
    include: { staff: { select: { id: true, name: true, staffCode: true } } },
    orderBy: { date: "desc" },
    take: 500,
  });
  const ids = [...new Set(rows.map((r) => r.staffId))];
  const outstanding: Record<string, { advance: number; loan: number }> = {};
  for (const id of ids) outstanding[id] = await outstandingFor(prisma, id);
  return { rows, outstanding };
});

const schema = z.object({
  staffId: z.string().min(1, "Select staff"),
  type: z.enum(["ADVANCE", "LOAN"]),
  date: z.string(),
  amount: z.coerce.number().positive(),
  installment: z.coerce.number().min(0).default(0),
  mode: z.enum(["CASH", "BANK", "UPI", "CHEQUE"]).default("CASH"),
  remarks: z.string().optional(),
});

export const POST = api("advance.edit", async (ctx) => {
  const raw = await body<Record<string, unknown>>(ctx.req);
  if (raw.action === "delete") {
    const a = await deleteAdvance(ctx.companyId, String(raw.id));
    await audit(ctx, "DELETE", "Advance", a.id, { type: a.type, amount: Number(a.amount) });
    return { ok: true };
  }
  if (raw.action === "installment") {
    // change how much is cut each month from salary (0 = recover everything from next salary)
    const inst = z.coerce.number().min(0).parse(raw.installment);
    const a = await prisma.staffAdvance.findFirst({ where: { id: String(raw.id), companyId: ctx.companyId } });
    if (!a) return Response.json({ error: "Not found" }, { status: 404 });
    const u = await prisma.staffAdvance.update({ where: { id: a.id }, data: { installment: inst } });
    await audit(ctx, "UPDATE", "Advance", a.id, { installmentFrom: Number(a.installment), installmentTo: inst });
    return u;
  }
  const v = schema.parse(raw);
  const a = await createAdvance(ctx.companyId, v, ctx.user.id);
  await audit(ctx, "CREATE", "Advance", a.id, { type: v.type, amount: v.amount, staffId: v.staffId });
  await waNotify(ctx.companyId, v.type, `${v.type === "LOAN" ? "Loan" : "Advance"} of Rs.${v.amount.toFixed(2)} given on ${v.date} by ${v.mode}${v.installment ? `, monthly recovery Rs.${v.installment.toFixed(2)}` : ", recovered from next salary"}.`, { staffId: v.staffId, admins: true });
  return a;
});

import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";

export const GET = api(null, async ({ companyId }) => {
  return prisma.department.findMany({ where: { companyId }, orderBy: { name: "asc" }, include: { _count: { select: { staff: true } } } });
});

export const POST = api("settings.edit", async (ctx) => {
  const b = await body<{ name?: string; id?: string; action?: string }>(ctx.req);
  if (b.action === "delete") {
    const d = await prisma.department.findFirst({ where: { id: String(b.id), companyId: ctx.companyId }, include: { _count: { select: { staff: true } } } });
    if (!d) throw new HttpError(404, "Department not found");
    if (d._count.staff) throw new HttpError(400, `${d._count.staff} staff are in this department. Move them first.`);
    await prisma.department.delete({ where: { id: d.id } });
    await audit(ctx, "DELETE", "Department", d.id, { name: d.name });
    return { ok: true };
  }
  const name = String(b.name || "").trim();
  if (name.length < 2) throw new HttpError(400, "Department name is required");
  const d = await prisma.department.create({ data: { companyId: ctx.companyId, name } });
  await audit(ctx, "CREATE", "Department", d.id, { name });
  return d;
});

import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError, parseDate } from "@/lib/util";

export const GET = api(null, async ({ req, companyId }) => {
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  return prisma.holiday.findMany({ where: { companyId, date: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) } }, orderBy: { date: "asc" } });
});

export const POST = api("settings.edit", async (ctx) => {
  const b = await body<{ action?: string; id?: string; date?: string; name?: string }>(ctx.req);
  if (b.action === "delete") {
    const h = await prisma.holiday.findFirst({ where: { id: String(b.id), companyId: ctx.companyId } });
    if (!h) throw new HttpError(404, "Holiday not found");
    await prisma.holiday.delete({ where: { id: h.id } });
    await audit(ctx, "DELETE", "Holiday", h.id, { name: h.name });
    return { ok: true };
  }
  const d = parseDate(b.date);
  if (!d || !b.name?.trim()) throw new HttpError(400, "Date and name are required");
  const h = await prisma.holiday.create({ data: { companyId: ctx.companyId, date: d, name: b.name.trim() } });
  await audit(ctx, "CREATE", "Holiday", h.id, { date: b.date, name: h.name });
  return h;
});

import { api } from "@/lib/api";
import { prisma } from "@/lib/db";
import { parseDate } from "@/lib/util";

export const GET = api("audit.view", async ({ req, companyId }) => {
  const sp = req.nextUrl.searchParams;
  const entity = sp.get("entity");
  const action = sp.get("action");
  const q = sp.get("q");
  const from = parseDate(sp.get("from"));
  const to = parseDate(sp.get("to"));
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const where = {
    companyId,
    ...(entity ? { entity } : {}),
    ...(action ? { action } : {}),
    ...(q ? { user: { name: { contains: q, mode: "insensitive" as const } } } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: new Date(to.getTime() + 86400000) } : {}) } } : {}),
  };
  const [total, rows, entities] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, include: { user: { select: { name: true, email: true } } }, orderBy: { createdAt: "desc" }, skip: (page - 1) * 100, take: 100 }),
    prisma.auditLog.findMany({ where: { companyId }, distinct: ["entity"], select: { entity: true } }),
  ]);
  return { total, page, size: 100, rows, entities: entities.map((e) => e.entity).sort() };
});

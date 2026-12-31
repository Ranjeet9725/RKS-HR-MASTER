import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";

export const GET = api(null, async ({ user }) => {
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.notification.count({ where: { userId: user.id, read: false } }),
  ]);
  return { items, unread };
});

export const POST = api(null, async ({ req, user }) => {
  const b = await body<{ action: string; id?: string }>(req);
  if (b.action === "read-all") await prisma.notification.updateMany({ where: { userId: user.id, read: false }, data: { read: true } });
  if (b.action === "read" && b.id) await prisma.notification.updateMany({ where: { id: b.id, userId: user.id }, data: { read: true } });
  return { ok: true };
});

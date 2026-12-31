import { api } from "@/lib/api";
import { prisma } from "@/lib/db";

export const GET = api("users.manage", async ({ req, user, companyId }) => {
  const userId = req.nextUrl.searchParams.get("userId");
  return prisma.loginHistory.findMany({
    where: {
      ...(userId ? { userId } : {}),
      ...(user.role === "SUPER_ADMIN" ? {} : { user: { companyId } }),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, email: true, success: true, reason: true, ip: true, userAgent: true, createdAt: true },
  });
});

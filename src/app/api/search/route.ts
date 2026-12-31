import { api } from "@/lib/api";
import { prisma } from "@/lib/db";

export const GET = api(null, async ({ req, companyId, can }) => {
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  if (q.length < 2 || !can("staff.view")) return { staff: [] };
  const staff = await prisma.staff.findMany({
    where: {
      companyId,
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { staffCode: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
        { designation: { contains: q, mode: "insensitive" } },
      ],
    },
    select: { id: true, staffCode: true, name: true, designation: true },
    take: 10,
    orderBy: { name: "asc" },
  });
  return { staff };
});

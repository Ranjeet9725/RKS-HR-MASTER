import { api } from "@/lib/api";
import { prisma } from "@/lib/db";
import { leaveBalances } from "@/lib/services/leave";
import { HttpError } from "@/lib/util";

export const GET = api("leave.view", async ({ req, companyId }) => {
  const staffId = req.nextUrl.searchParams.get("staffId");
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  if (!staffId) throw new HttpError(400, "Select staff");
  if (!(await prisma.staff.findFirst({ where: { id: staffId, companyId } }))) throw new HttpError(404, "Staff not found");
  return leaveBalances(companyId, staffId, year);
});

import { api } from "@/lib/api";
import { leaveBalances } from "@/lib/services/leave";
import { HttpError } from "@/lib/util";

export const GET = api(null, async ({ req, user, companyId }) => {
  if (!user.staffId) throw new HttpError(403, "This login is not linked to a staff record");
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  return leaveBalances(companyId, user.staffId, year);
});

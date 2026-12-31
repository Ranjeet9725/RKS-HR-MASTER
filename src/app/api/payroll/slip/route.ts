// Salary slip PDF: ?ids=a,b,c  or  ?year=2026&month=11 (all slips of the month in one PDF)
import { api, fileResponse } from "@/lib/api";
import { prisma } from "@/lib/db";
import { salarySlipPdf } from "@/lib/pdf";
import { HttpError, monthLabel } from "@/lib/util";

export const GET = api(null, async ({ req, user, companyId, can }) => {
  const sp = req.nextUrl.searchParams;
  const ids = (sp.get("ids") || "").split(",").filter(Boolean);
  const year = Number(sp.get("year"));
  const month = Number(sp.get("month"));
  const where = ids.length ? { id: { in: ids }, companyId } : year && month ? { companyId, year, month } : null;
  if (!where) throw new HttpError(400, "Choose salary slips");
  // staff can only download their own slips
  const own = !can("payroll.view");
  if (own && !user.staffId) throw new HttpError(403, "No permission");
  const slips = await prisma.payslip.findMany({ where: { ...where, ...(own ? { staffId: user.staffId! } : {}) }, select: { id: true, year: true, month: true, staff: { select: { staffCode: true } } } });
  if (!slips.length) throw new HttpError(404, "No salary slips found");
  const pdf = await salarySlipPdf(slips.map((s) => s.id));
  const name = slips.length === 1 ? `SalarySlip_${slips[0].staff.staffCode}_${slips[0].year}_${slips[0].month}.pdf` : `SalarySlips_${monthLabel(slips[0].year, slips[0].month)}.pdf`;
  return fileResponse(pdf, name, "application/pdf", true);
});

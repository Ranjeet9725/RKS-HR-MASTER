import { api, fileResponse } from "@/lib/api";
import { buildReport, REPORTS, ReportFilters } from "@/lib/reports";
import { exportTable } from "@/lib/export";
import { HttpError } from "@/lib/util";
import { audit } from "@/lib/audit";
import type { Permission } from "@/lib/permissions";

export const GET = api(null, async (ctx) => {
  const def = REPORTS[ctx.params.type];
  if (!def) throw new HttpError(404, "Unknown report");
  // Staff register can also be exported from Staff Master; other reports need reports.view + module permission
  const need = def.perm as Permission;
  if (!ctx.can(need) || (ctx.params.type !== "staff" && !ctx.can("reports.view"))) throw new HttpError(403, "You do not have permission for this report");
  const sp = ctx.req.nextUrl.searchParams;
  const f: ReportFilters = {};
  for (const k of ["from", "to", "month", "year", "staffId", "departmentId", "groupId", "contractorId", "status", "q"] as const) {
    const v = sp.get(k);
    if (v) f[k] = v;
  }
  const table = await buildReport(ctx.params.type, ctx.companyId, f, { canSeeAadhaar: ctx.can("staff.aadhaar") });
  const format = sp.get("format") || "json";
  if (format === "json") return table;
  if (!["pdf", "xlsx", "csv"].includes(format)) throw new HttpError(400, "Unknown format");
  const out = await exportTable(table, format);
  await audit(ctx, "EXPORT", "Report", ctx.params.type, { format, filters: f });
  return fileResponse(out.data, out.filename, out.mime, format === "pdf");
});

// Bulk staff import from CSV or Excel. ?dryRun=1 validates and previews without saving.
import { api, fileResponse } from "@/lib/api";
import { prisma } from "@/lib/db";
import { parseCsv } from "@/lib/csv";
import { createStaff, staffSchema } from "@/lib/services/staff";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";
import { ZodError } from "zod";

const COLS: [string, string][] = [
  ["Name", "name"], ["Father Name", "fatherName"], ["Gender", "gender"], ["DOB", "dob"], ["Phone", "phone"], ["Email", "email"],
  ["Address", "address"], ["Aadhaar", "aadhaar"], ["PAN", "pan"], ["Bank Name", "bankName"], ["Bank Account", "bankAccount"],
  ["IFSC", "ifsc"], ["UAN", "uan"], ["ESIC", "esic"], ["Department", "department"], ["Designation", "designation"],
  ["Joining Date", "joiningDate"], ["Salary Type", "salaryType"], ["Basic", "basicSalary"], ["HRA", "hra"],
  ["Conveyance", "conveyance"], ["Other Allowance", "otherAllowance"], ["OT Rate", "otRatePerHour"],
  ["Thumb No", "thumbNo"], ["Bank Cash", "payMode"], ["Group", "group"], ["Contractor", "contractor"], ["Shift", "shift"],
];

export const GET = api("staff.import", async () => {
  const header = COLS.map((c) => c[0]).join(",");
  const help = "# Dates as YYYY-MM-DD or DD/MM/YYYY. Salary Type = MONTHLY or DAILY (Basic = daily rate for DAILY). Bank Cash = BANK or CASH. New Group / Contractor names are created; Shift must already exist. Delete this line before importing.";
  return fileResponse("\uFEFF" + header + "\r\n" + help + "\r\n", "staff_import_template.csv", "text/csv");
});

async function readRows(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) return parseCsv(await file.text());
  if (name.endsWith(".xlsx")) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as never);
    const ws = wb.worksheets[0];
    const out: string[][] = [];
    ws.eachRow((r) => {
      const vals = (r.values as unknown[]).slice(1).map((v) => {
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        if (v && typeof v === "object" && "text" in (v as object)) return String((v as { text: string }).text);
        if (v && typeof v === "object" && "result" in (v as object)) return String((v as { result: unknown }).result ?? "");
        return v === null || v === undefined ? "" : String(v);
      });
      out.push(vals);
    });
    return out;
  }
  throw new HttpError(400, "Upload a .csv or .xlsx file");
}

export const POST = api("staff.import", async (ctx) => {
  const dryRun = ctx.req.nextUrl.searchParams.get("dryRun") === "1";
  const form = await ctx.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a file");
  const rows = (await readRows(file)).filter((r) => !String(r[0] ?? "").startsWith("#"));
  if (rows.length < 2) throw new HttpError(400, "File has no data rows");
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = COLS.map(([label, key]) => [key, header.indexOf(label.toLowerCase())] as const);
  if (header.indexOf("name") < 0 || header.indexOf("joining date") < 0) throw new HttpError(400, "Header must contain at least 'Name' and 'Joining Date'. Download the template.");
  const depts = await prisma.department.findMany({ where: { companyId: ctx.companyId } });
  const groups = await prisma.staffGroup.findMany({ where: { companyId: ctx.companyId } });
  const contractors = await prisma.contractor.findMany({ where: { companyId: ctx.companyId } });
  const shifts = await prisma.shift.findMany({ where: { companyId: ctx.companyId } });
  const byName = <T extends { name: string }>(list: T[], n: string) => (n ? list.find((x) => x.name.toLowerCase() === n.toLowerCase()) : undefined);
  const results: { row: number; name: string; ok: boolean; message: string }[] = [];
  let created = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const obj: Record<string, unknown> = {};
    for (const [key, j] of idx) if (j >= 0) obj[key] = (r[j] ?? "").trim();
    const deptName = String(obj.department || "").trim();
    delete obj.department;
    const groupName = String(obj.group || "").trim(), contractorName = String(obj.contractor || "").trim(), shiftName = String(obj.shift || "").trim();
    delete obj.group;
    delete obj.contractor;
    delete obj.shift;
    if (obj.salaryType) obj.salaryType = String(obj.salaryType).toUpperCase();
    try {
      let dept = deptName ? depts.find((d) => d.name.toLowerCase() === deptName.toLowerCase()) : undefined;
      const shift = byName(shifts, shiftName);
      if (shiftName && !shift) throw new Error(`Shift "${shiftName}" not found - create it in Shifts first`);
      let group = byName(groups, groupName), contractor = byName(contractors, contractorName);
      const input = staffSchema.parse({ ...obj, departmentId: dept?.id ?? null, groupId: group?.id ?? null, contractorId: contractor?.id ?? null, shiftId: shift?.id ?? null });
      if (!dryRun) {
        if (deptName && !dept) {
          dept = await prisma.department.create({ data: { companyId: ctx.companyId, name: deptName } });
          depts.push(dept);
          input.departmentId = dept.id;
        }
        if (groupName && !group) {
          group = await prisma.staffGroup.create({ data: { companyId: ctx.companyId, name: groupName } });
          groups.push(group);
          input.groupId = group.id;
        }
        if (contractorName && !contractor) {
          contractor = await prisma.contractor.create({ data: { companyId: ctx.companyId, name: contractorName } });
          contractors.push(contractor);
          input.contractorId = contractor.id;
        }
        const s = await createStaff(ctx.companyId, input);
        created++;
        results.push({ row: i + 1, name: input.name, ok: true, message: `Created ${s.staffCode}` });
      } else results.push({ row: i + 1, name: input.name, ok: true, message: deptName && !dept ? `OK (new department "${deptName}" will be created)` : "OK" });
    } catch (e) {
      const msg = e instanceof ZodError ? e.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ") : (e as Error).message;
      results.push({ row: i + 1, name: String(obj.name || ""), ok: false, message: msg });
    }
  }
  if (!dryRun && created) await audit(ctx, "IMPORT", "Staff", null, { file: file.name, created, failed: results.length - created });
  return { dryRun, created, failed: results.filter((r) => !r.ok).length, results };
});

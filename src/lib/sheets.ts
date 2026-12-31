// Google Sheets sync of the main registers. PostgreSQL stays the master; Sheets is a read-only copy.
// Passwords / password hashes / tokens are never part of any register. Aadhaar is masked.
import { prisma } from "./db";
import { maskAadhaar, monthLabel, num, round2, ymd } from "./util";

export const sheetsConfigured = () => !!(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY);
export const REGISTERS = ["Staff", "Attendance", "Leave", "Payroll", "Payments", "Advances"] as const;
export type Register = (typeof REGISTERS)[number];

/** Builds rows (header first). Pure data from the database - safe fields only. */
export async function registerRows(companyId: string, reg: Register): Promise<(string | number)[][]> {
  switch (reg) {
    case "Staff": {
      const s = await prisma.staff.findMany({ where: { companyId }, include: { department: true }, orderBy: { staffCode: "asc" } });
      return [
        ["Staff ID", "Name", "Department", "Designation", "Phone", "Aadhaar (masked)", "Joining", "Leaving", "Status", "Salary Type", "Basic/Rate", "HRA", "Conveyance", "Other"],
        ...s.map((x) => [x.staffCode, x.name, x.department?.name ?? "", x.designation ?? "", x.phone ?? "", maskAadhaar(x.aadhaar), ymd(x.joiningDate), ymd(x.leavingDate), x.status, x.salaryType, num(x.basicSalary), num(x.hra), num(x.conveyance), num(x.otherAllowance)]),
      ];
    }
    case "Attendance": {
      const since = new Date(Date.now() - 92 * 86400000);
      const a = await prisma.attendance.findMany({ where: { companyId, date: { gte: since } }, include: { staff: true }, orderBy: [{ date: "asc" }, { staff: { staffCode: "asc" } }] });
      return [["Date", "Staff ID", "Name", "Status", "OT Hours", "Remarks"], ...a.map((x) => [ymd(x.date), x.staff.staffCode, x.staff.name, x.status, num(x.otHours), x.remarks ?? ""])];
    }
    case "Leave": {
      const l = await prisma.leaveApplication.findMany({ where: { companyId }, include: { staff: true, leaveType: true }, orderBy: { fromDate: "asc" } });
      return [["Staff ID", "Name", "Type", "From", "To", "Days", "Reason", "Status"], ...l.map((x) => [x.staff.staffCode, x.staff.name, x.leaveType.code, ymd(x.fromDate), ymd(x.toDate), num(x.days), x.reason, x.status])];
    }
    case "Payroll": {
      const p = await prisma.payslip.findMany({ where: { companyId }, include: { staff: true }, orderBy: [{ year: "asc" }, { month: "asc" }, { staff: { staffCode: "asc" } }] });
      return [
        ["Month", "Staff ID", "Name", "Payable Days", "OT Hours", "Gross", "Leave Ded.", "Advance", "Loan", "Other Ded.", "Net", "Paid", "Due", "Status"],
        ...p.map((x) => [monthLabel(x.year, x.month), x.staff.staffCode, x.staff.name, num(x.payableDays), num(x.otHours), num(x.grossEarnings), num(x.leaveDeduction), num(x.advanceDeduction), num(x.loanDeduction), num(x.otherDeduction), num(x.netSalary), num(x.paidAmount), round2(num(x.netSalary) - num(x.paidAmount)), x.status]),
      ];
    }
    case "Payments": {
      const p = await prisma.salaryPayment.findMany({ where: { companyId }, include: { staff: true, payslip: true }, orderBy: { date: "asc" } });
      return [["Date", "Staff ID", "Name", "Salary Month", "Mode", "Reference", "Amount"], ...p.map((x) => [ymd(x.date), x.staff.staffCode, x.staff.name, monthLabel(x.payslip.year, x.payslip.month), x.mode, x.reference ?? "", num(x.amount)])];
    }
    case "Advances": {
      const a = await prisma.staffAdvance.findMany({ where: { companyId }, include: { staff: true }, orderBy: { date: "asc" } });
      return [["Date", "Staff ID", "Name", "Type", "Amount", "Monthly Recovery", "Mode", "Remarks"], ...a.map((x) => [ymd(x.date), x.staff.staffCode, x.staff.name, x.type, num(x.amount), num(x.installment), x.mode, x.remarks ?? ""])];
    }
  }
}

async function token() {
  const { JWT } = await import("google-auth-library");
  const client = new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const t = await client.getAccessToken();
  if (!t.token) throw new Error("Could not get Google access token");
  return t.token;
}

/** Overwrites one tab per register in the spreadsheet (creates tabs if missing). */
export async function syncToSheets(companyId: string, sheetId: string, regs: Register[]) {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
  const tk = await token();
  const H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
  const meta = await fetch(`${base}?fields=sheets.properties.title`, { headers: H });
  if (!meta.ok) throw new Error(`Cannot open spreadsheet (${meta.status}). Share it with the service account email as Editor.`);
  const titles = ((await meta.json()) as { sheets: { properties: { title: string } }[] }).sheets.map((s) => s.properties.title);
  const missing = regs.filter((r) => !titles.includes(r));
  if (missing.length) {
    const r = await fetch(`${base}:batchUpdate`, { method: "POST", headers: H, body: JSON.stringify({ requests: missing.map((title) => ({ addSheet: { properties: { title } } })) }) });
    if (!r.ok) throw new Error(`Could not create tabs: ${(await r.text()).slice(0, 200)}`);
  }
  const results: { register: Register; rows: number; ok: boolean; message?: string }[] = [];
  for (const reg of regs) {
    try {
      const rows = await registerRows(companyId, reg);
      const c = await fetch(`${base}/values/${encodeURIComponent(reg)}:clear`, { method: "POST", headers: H, body: "{}" });
      if (!c.ok) throw new Error(`clear failed ${c.status}`);
      const u = await fetch(`${base}/values/${encodeURIComponent(reg + "!A1")}?valueInputOption=RAW`, { method: "PUT", headers: H, body: JSON.stringify({ values: rows }) });
      if (!u.ok) throw new Error(`write failed ${u.status}: ${(await u.text()).slice(0, 200)}`);
      results.push({ register: reg, rows: rows.length - 1, ok: true });
      await prisma.syncLog.create({ data: { companyId, target: "GOOGLE_SHEETS", register: reg, rows: rows.length - 1, success: true } });
    } catch (e) {
      results.push({ register: reg, rows: 0, ok: false, message: (e as Error).message });
      await prisma.syncLog.create({ data: { companyId, target: "GOOGLE_SHEETS", register: reg, rows: 0, success: false, message: (e as Error).message.slice(0, 500) } });
    }
  }
  return results;
}

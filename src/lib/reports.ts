// Report definitions. Every report reads live data from PostgreSQL with the given filters.
import { prisma } from "./db";
import { Column, TableData } from "./export";
import { calculatePayroll, AttStatus, runningBalance } from "./payroll-calc";
import { HttpError, maskAadhaar, monthEnd, monthLabel, monthStart, num, parseDate, round2, dmy } from "./util";
import { outstandingFor } from "./services/payroll";
import { leaveBalances } from "./services/leave";
import { resolveRules, shiftInclude, DAY_SHORT } from "./shifts";
import { sheetFigures, sundayText } from "./salary-sheet";

export interface ReportFilters {
  from?: string;
  to?: string;
  month?: string;
  year?: string;
  staffId?: string;
  departmentId?: string;
  groupId?: string;
  contractorId?: string;
  status?: string;
  q?: string;
}

export const REPORTS: Record<string, { title: string; filters: (keyof ReportFilters)[]; perm: string }> = {
  staff: { title: "Staff Register", filters: ["departmentId", "groupId", "contractorId", "status", "q"], perm: "staff.view" },
  "attendance-summary": { title: "Monthly Attendance Summary", filters: ["month", "year", "departmentId", "groupId", "contractorId", "staffId"], perm: "attendance.view" },
  "attendance-detail": { title: "Attendance Detail", filters: ["from", "to", "departmentId", "groupId", "contractorId", "staffId", "status"], perm: "attendance.view" },
  leave: { title: "Leave Register", filters: ["from", "to", "departmentId", "groupId", "contractorId", "staffId", "status"], perm: "leave.view" },
  "leave-balance": { title: "Leave Balance", filters: ["year", "departmentId", "groupId", "contractorId", "staffId"], perm: "leave.view" },
  "salary-sheet": { title: "Salary Sheet", filters: ["month", "year", "departmentId", "groupId", "contractorId", "staffId"], perm: "payroll.view" },
  payroll: { title: "Salary Register", filters: ["month", "year", "departmentId", "groupId", "contractorId", "staffId", "status"], perm: "payroll.view" },
  payments: { title: "Salary Payments", filters: ["from", "to", "departmentId", "groupId", "contractorId", "staffId"], perm: "payroll.view" },
  advances: { title: "Advance & Loan Register", filters: ["from", "to", "departmentId", "groupId", "contractorId", "staffId", "status"], perm: "payroll.view" },
  ledger: { title: "Staff Ledger", filters: ["staffId", "from", "to"], perm: "ledger.view" },
};

const C = (key: string, label: string, type?: Column["type"], width?: number): Column => ({ key, label, type, width });

function staffWhere(f: ReportFilters) {
  return {
    ...(f.staffId ? { id: f.staffId } : {}),
    ...(f.departmentId ? { departmentId: f.departmentId } : {}),
    ...(f.groupId ? { groupId: f.groupId } : {}),
    ...(f.contractorId ? { contractorId: f.contractorId } : {}),
  };
}
function ym(f: ReportFilters) {
  const now = new Date();
  const year = Number(f.year) || now.getFullYear();
  const month = Number(f.month) || now.getMonth() + 1;
  if (month < 1 || month > 12) throw new HttpError(400, "Invalid month");
  return { year, month };
}
function range(f: ReportFilters) {
  const now = new Date();
  const from = parseDate(f.from) ?? new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
  const to = parseDate(f.to) ?? new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0));
  if (to < from) throw new HttpError(400, "To date is before from date");
  return { from, to };
}
const sum = (rows: Record<string, unknown>[], k: string) => round2(rows.reduce((s, r) => s + num(r[k]), 0));

export async function buildReport(type: string, companyId: string, f: ReportFilters, opts: { canSeeAadhaar: boolean }): Promise<TableData> {
  const def = REPORTS[type];
  if (!def) throw new HttpError(404, "Unknown report");
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const base = { company: { name: company.name, address: company.address, logo: company.logo }, title: def.title };

  switch (type) {
    case "staff": {
      const rows = await prisma.staff.findMany({
        where: {
          companyId,
          ...staffWhere(f),
          ...(f.status ? { status: f.status as never } : {}),
          ...(f.q ? { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { staffCode: { contains: f.q, mode: "insensitive" } }, { phone: { contains: f.q } }] } : {}),
        },
        include: { department: true },
        orderBy: { staffCode: "asc" },
      });
      return {
        ...base,
        subtitle: `${rows.length} staff`,
        columns: [
          C("staffCode", "Staff ID"), C("name", "Name", "text", 1.8), C("department", "Department"), C("designation", "Designation"),
          C("phone", "Phone"), C("aadhaar", "Aadhaar"), C("joiningDate", "Joining", "date"), C("salaryType", "Type"),
          C("basicSalary", "Basic / Rate", "money"), C("gross", "Monthly Fixed", "money"), C("status", "Status"),
        ],
        rows: rows.map((s) => ({
          staffCode: s.staffCode, name: s.name, department: s.department?.name ?? "", designation: s.designation ?? "", phone: s.phone ?? "",
          aadhaar: opts.canSeeAadhaar ? s.aadhaar ?? "" : maskAadhaar(s.aadhaar), joiningDate: s.joiningDate, salaryType: s.salaryType,
          basicSalary: num(s.basicSalary), gross: s.salaryType === "MONTHLY" ? round2(num(s.basicSalary) + num(s.hra) + num(s.conveyance) + num(s.otherAllowance)) : null,
          status: s.status,
        })),
      };
    }
    case "attendance-summary": {
      const { year, month } = ym(f);
      const from = monthStart(year, month), to = monthEnd(year, month);
      const staff = await prisma.staff.findMany({
        where: { companyId, ...staffWhere(f), joiningDate: { lte: to }, OR: [{ leavingDate: null }, { leavingDate: { gte: from } }] },
        include: { department: true, attendance: { where: { date: { gte: from, lte: to } } }, ...shiftInclude },
        orderBy: { staffCode: "asc" },
      });
      const hols = await prisma.holiday.findMany({ where: { companyId, date: { gte: from, lte: to } } });
      const defShift = await prisma.shift.findFirst({ where: { companyId, isDefault: true } });
      const rows = staff.map((s) => {
        const r = calculatePayroll({
          weeklyOffDays: resolveRules(s, company.weeklyOff, defShift).weeklyOffs,
          year, month, salaryType: "MONTHLY", basic: 0, hra: 0, conveyance: 0, otherAllowance: 0, otRatePerHour: 0,
          joiningDate: s.joiningDate, leavingDate: s.leavingDate, weeklyOffDay: company.weeklyOff, holidays: hols.map((h) => h.date),
          attendance: s.attendance.map((a) => ({ date: a.date, status: a.status as AttStatus, otHours: num(a.otHours) })),
        });
        return {
          staffCode: s.staffCode, name: s.name, department: s.department?.name ?? "", present: r.presentDays, halfDays: r.halfDays, absent: r.absentDays,
          weeklyOff: r.weeklyOffs, holidays: r.holidays, paidLeave: r.paidLeaveDays, unpaidLeave: r.unpaidLeaveDays, payable: r.payableDays, ot: r.otHours,
          marked: s.attendance.length,
        };
      });
      return {
        ...base,
        subtitle: monthLabel(year, month),
        columns: [
          C("staffCode", "Staff ID"), C("name", "Name", "text", 1.8), C("department", "Dept"), C("present", "Present", "number"), C("halfDays", "Half Days", "number"),
          C("absent", "Absent", "number"), C("weeklyOff", "W. Off", "number"), C("holidays", "Holiday", "number"), C("paidLeave", "Paid Lv", "number"),
          C("unpaidLeave", "Unpaid Lv", "number"), C("payable", "Payable Days", "number"), C("ot", "OT Hrs", "number"), C("marked", "Days Marked", "number"),
        ],
        rows,
        totals: rows.length ? { name: "TOTAL", ot: sum(rows, "ot"), present: sum(rows, "present"), absent: sum(rows, "absent"), payable: sum(rows, "payable") } : undefined,
      };
    }
    case "attendance-detail": {
      const { from, to } = range(f);
      const rows = await prisma.attendance.findMany({
        where: { companyId, date: { gte: from, lte: to }, ...(f.status ? { status: f.status as never } : {}), staff: staffWhere(f) },
        include: { staff: { include: { department: true } } },
        orderBy: [{ date: "asc" }, { staff: { staffCode: "asc" } }],
      });
      const out = rows.map((a) => ({ date: a.date, staffCode: a.staff.staffCode, name: a.staff.name, department: a.staff.department?.name ?? "", status: a.status.replace(/_/g, " "), ot: num(a.otHours), remarks: a.remarks ?? "" }));
      return {
        ...base,
        subtitle: `${dmy(from)} to ${dmy(to)}`,
        columns: [C("date", "Date", "date"), C("staffCode", "Staff ID"), C("name", "Name", "text", 1.8), C("department", "Dept"), C("status", "Status"), C("ot", "OT Hrs", "number"), C("remarks", "Remarks", "text", 1.8)],
        rows: out,
        totals: out.length ? { name: `${out.length} records`, ot: sum(out, "ot") } : undefined,
      };
    }
    case "leave": {
      const { from, to } = range(f);
      const rows = await prisma.leaveApplication.findMany({
        where: { companyId, fromDate: { lte: to }, toDate: { gte: from }, ...(f.status ? { status: f.status as never } : {}), staff: staffWhere(f) },
        include: { staff: { include: { department: true } }, leaveType: true },
        orderBy: { fromDate: "asc" },
      });
      const out = rows.map((l) => ({ staffCode: l.staff.staffCode, name: l.staff.name, department: l.staff.department?.name ?? "", type: l.leaveType.name, fromDate: l.fromDate, toDate: l.toDate, days: num(l.days), reason: l.reason, status: l.status }));
      return {
        ...base,
        subtitle: `${dmy(from)} to ${dmy(to)}`,
        columns: [C("staffCode", "Staff ID"), C("name", "Name", "text", 1.6), C("department", "Dept"), C("type", "Leave Type"), C("fromDate", "From", "date"), C("toDate", "To", "date"), C("days", "Days", "number"), C("reason", "Reason", "text", 2), C("status", "Status")],
        rows: out,
        totals: out.length ? { name: "TOTAL", days: sum(out, "days") } : undefined,
      };
    }
    case "leave-balance": {
      const year = Number(f.year) || new Date().getFullYear();
      const staff = await prisma.staff.findMany({ where: { companyId, status: "ACTIVE", ...staffWhere(f) }, include: { department: true }, orderBy: { staffCode: "asc" } });
      const out: Record<string, unknown>[] = [];
      for (const s of staff)
        for (const b of await leaveBalances(companyId, s.id, year))
          out.push({ staffCode: s.staffCode, name: s.name, department: s.department?.name ?? "", type: b.name, allotted: b.allotted, used: b.used, pending: b.pending, balance: b.balance });
      return {
        ...base,
        subtitle: `Year ${year}`,
        columns: [C("staffCode", "Staff ID"), C("name", "Name", "text", 1.6), C("department", "Dept"), C("type", "Leave Type"), C("allotted", "Allotted", "number"), C("used", "Used", "number"), C("pending", "Pending", "number"), C("balance", "Balance", "number")],
        rows: out,
      };
    }
    case "salary-sheet": {
      // Same column order as the company's paper salary sheet
      const { year, month } = ym(f);
      const from = monthStart(year, month);
      const slips = await prisma.payslip.findMany({
        where: { companyId, year, month, staff: staffWhere(f) },
        include: { staff: { include: { ...shiftInclude, revisions: { where: { effectiveFrom: { lte: monthEnd(year, month) } }, orderBy: { effectiveFrom: "desc" }, take: 1 } } }, payments: { orderBy: { date: "desc" } } },
        orderBy: { staff: { staffCode: "asc" } },
      });
      const defShift = await prisma.shift.findFirst({ where: { companyId, isDefault: true } });
      const vouchers = await prisma.tallyVoucher.findMany({ where: { companyId, kind: "SALARY", sourceType: "PAYSLIP", sourceId: { in: slips.map((p) => p.id) } } });
      const vBy = new Map(vouchers.map((v) => [v.sourceId, v]));
      const prev = await prisma.ledgerEntry.groupBy({ by: ["staffId"], where: { companyId, staffId: { in: slips.map((p) => p.staffId) }, date: { lt: from } }, _sum: { credit: true, debit: true } });
      const prevBy = new Map(prev.map((x) => [x.staffId, round2(num(x._sum.credit) - num(x._sum.debit))]));
      const out = slips.map((p, i) => {
        const st = p.staff;
        const rules = resolveRules(st, company.weeklyOff, defShift);
        const fixed = st.salaryType === "DAILY" ? num(st.basicSalary) : round2(num(st.basicSalary) + num(st.hra) + num(st.conveyance) + num(st.otherAllowance));
        const fg = sheetFigures(p);
        const v = vBy.get(p.id);
        const rev = st.revisions[0];
        const revThisMonth = rev && rev.effectiveFrom >= from;
        const lessHours = num(p.lessHours);
        return {
          thumb: st.thumbNo ?? "", sr: i + 1, name: st.name, group: st.group?.name ?? "",
          sunday: sundayText(p.sundayNote, rules.weeklyOffs),
          monthDay: fg.monthDay, duty: rules.workHours, payMode: st.payMode, salary: fixed, working: fg.working, salaryAmt: fg.salaryAmt,
          prev: Math.max(prevBy.get(p.staffId) ?? 0, 0), addi: fg.addi, less: lessHours || (p.lateNote ?? ""), lessAmt: round2(fg.lessAmt + fg.other), advance: fg.advance, total: fg.total,
          ot: fg.ot, otAmt: fg.otAmt, payable: fg.payable, paid: num(p.paidAmount), date: p.payments[0]?.date ?? null,
          entry: v ? (v.status === "POSTED" ? "ok" : v.status.toLowerCase()) : "", tallyAmt: fg.tallyAmt, tallyText: `${Math.round(fg.tallyAmt)} ${st.name}`,
          remark: [p.remarks, fg.other ? `other cut ${fg.other}` : ""].filter(Boolean).join(" | "), abDt: num(p.absentDays) || null,
          oldSalary: revThisMonth ? num(rev.oldBasic) : null, inc: revThisMonth ? num(rev.increment) : null, newSalary: revThisMonth ? num(rev.newBasic) : null,
        };
      });
      const t = (k: string) => sum(out, k);
      return {
        ...base,
        title: "Salary Sheet",
        subtitle: `${monthLabel(year, month)} | Salary Amt = Salary / Month Day x Working Day; Less Amount = less hours x Salary / Month Day / Duty Hours; Total = Salary Amt + Addi - Less - Advance; Payable = Total + OT Amount; Tally Entry = Payable + Advance. Prev m salary = still unpaid from earlier months (shown, not added).`,
        columns: [
          C("thumb", "Thum", "text", 0.6), C("sr", "Sr no", "number", 0.5), C("name", "Name", "text", 1.6), C("group", "Group", "text", 0.9), C("sunday", "Sunday ON/Off", "text", 0.7),
          C("monthDay", "Month Day", "number", 0.6), C("duty", "Duty Hours", "number", 0.6), C("payMode", "Bank Cash", "text", 0.6), C("salary", "Salary", "money"),
          C("working", "Working Day", "number", 0.6), C("salaryAmt", "Salary Amt", "money"), C("prev", "prev m salary", "money"), C("addi", "Addi", "money"),
          C("less", "less In time out time", "text", 0.7), C("lessAmt", "Amount", "money"), C("advance", "Advance", "money"), C("total", "Total salary", "money"),
          C("ot", "Over time", "number", 0.6), C("otAmt", "Over Time Amount", "money"), C("payable", "Payble salary", "money"), C("paid", "Paid salry", "money"),
          C("date", "date", "date"), C("entry", "entry", "text", 0.5), C("tallyText", "Tally Entry Amount", "text", 1.3), C("remark", "Remark", "text", 1.1),
          C("abDt", "Ab DT", "number", 0.5), C("oldSalary", "Old salary", "money"), C("inc", "salary in", "money"), C("newSalary", "new salary", "money"),
        ],
        rows: out,
        totals: out.length
          ? { name: "TOTAL", salaryAmt: t("salaryAmt"), prev: t("prev"), addi: t("addi"), lessAmt: t("lessAmt"), advance: t("advance"), total: t("total"), ot: t("ot"), otAmt: t("otAmt"), payable: t("payable"), paid: t("paid"), tallyText: String(Math.round(t("tallyAmt"))) }
          : undefined,
      };
    }
    case "payroll": {      const { year, month } = ym(f);
      const rows = await prisma.payslip.findMany({
        where: { companyId, year, month, ...(f.status ? { status: f.status as never } : {}), staff: staffWhere(f) },
        include: { staff: { include: { department: true } } },
        orderBy: { staff: { staffCode: "asc" } },
      });
      const out = rows.map((p) => ({
        staffCode: p.staff.staffCode, name: p.staff.name, department: p.staff.department?.name ?? "", payable: num(p.payableDays), ot: num(p.otHours),
        gross: num(p.grossEarnings), leave: num(p.leaveDeduction), advance: round2(num(p.advanceDeduction) + num(p.loanDeduction)), other: round2(num(p.otherDeduction) + num(p.lateDeduction)),
        net: num(p.netSalary), paid: num(p.paidAmount), due: round2(num(p.netSalary) - num(p.paidAmount)), status: p.status,
      }));
      const tot = (k: string) => sum(out, k);
      return {
        ...base,
        subtitle: monthLabel(year, month),
        columns: [
          C("staffCode", "Staff ID"), C("name", "Name", "text", 1.6), C("department", "Dept"), C("payable", "Pay Days", "number", 0.8), C("ot", "OT Hrs", "number", 0.7),
          C("gross", "Gross", "money"), C("leave", "Leave Ded.", "money"), C("advance", "Adv/Loan", "money"), C("other", "Other Ded.", "money"),
          C("net", "Net Salary", "money"), C("paid", "Paid", "money"), C("due", "Due", "money"), C("status", "Status", "text", 0.8),
        ],
        rows: out,
        totals: out.length ? { name: "TOTAL", gross: tot("gross"), leave: tot("leave"), advance: tot("advance"), other: tot("other"), net: tot("net"), paid: tot("paid"), due: tot("due") } : undefined,
      };
    }
    case "payments": {
      const { from, to } = range(f);
      const rows = await prisma.salaryPayment.findMany({
        where: { companyId, date: { gte: from, lte: to }, staff: staffWhere(f) },
        include: { staff: { include: { department: true } }, payslip: true },
        orderBy: { date: "asc" },
      });
      const out = rows.map((p) => ({ date: p.date, staffCode: p.staff.staffCode, name: p.staff.name, department: p.staff.department?.name ?? "", period: monthLabel(p.payslip.year, p.payslip.month), mode: p.mode, reference: p.reference ?? "", amount: num(p.amount) }));
      return {
        ...base,
        subtitle: `${dmy(from)} to ${dmy(to)}`,
        columns: [C("date", "Date", "date"), C("staffCode", "Staff ID"), C("name", "Name", "text", 1.6), C("department", "Dept"), C("period", "Salary Month"), C("mode", "Mode"), C("reference", "Reference"), C("amount", "Amount", "money")],
        rows: out,
        totals: out.length ? { name: "TOTAL", amount: sum(out, "amount") } : undefined,
      };
    }
    case "advances": {
      const { from, to } = range(f);
      const rows = await prisma.staffAdvance.findMany({
        where: { companyId, date: { gte: from, lte: to }, ...(f.status === "ADVANCE" || f.status === "LOAN" ? { type: f.status } : {}), staff: staffWhere(f) },
        include: { staff: { include: { department: true } } },
        orderBy: { date: "asc" },
      });
      const outCache = new Map<string, { advance: number; loan: number }>();
      const out: Record<string, unknown>[] = [];
      for (const a of rows) {
        if (!outCache.has(a.staffId)) outCache.set(a.staffId, await outstandingFor(prisma, a.staffId));
        const o = outCache.get(a.staffId)!;
        out.push({ date: a.date, staffCode: a.staff.staffCode, name: a.staff.name, type: a.type, mode: a.mode, amount: num(a.amount), installment: num(a.installment) || null, outstanding: a.type === "LOAN" ? o.loan : o.advance, remarks: a.remarks ?? "" });
      }
      return {
        ...base,
        subtitle: `${dmy(from)} to ${dmy(to)} (outstanding = current total for staff & type)`,
        columns: [C("date", "Date", "date"), C("staffCode", "Staff ID"), C("name", "Name", "text", 1.6), C("type", "Type"), C("mode", "Mode"), C("amount", "Amount", "money"), C("installment", "Monthly Recovery", "money"), C("outstanding", "Staff Outstanding", "money"), C("remarks", "Remarks", "text", 1.6)],
        rows: out,
        totals: out.length ? { name: "TOTAL", amount: sum(out, "amount") } : undefined,
      };
    }
    case "ledger": {
      if (!f.staffId) throw new HttpError(400, "Select a staff for the ledger");
      const staff = await prisma.staff.findFirst({ where: { id: f.staffId, companyId } });
      if (!staff) throw new HttpError(404, "Staff not found");
      const from = parseDate(f.from);
      const to = parseDate(f.to);
      const opening = from
        ? await prisma.ledgerEntry.aggregate({ where: { staffId: staff.id, date: { lt: from } }, _sum: { debit: true, credit: true } })
        : null;
      const openBal = opening ? round2(num(opening._sum.credit) - num(opening._sum.debit)) : 0;
      const rows = await prisma.ledgerEntry.findMany({
        where: { staffId: staff.id, date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      });
      const withBal = runningBalance(rows.map((r) => ({ date: r.date, type: r.type, narration: r.narration, debit: num(r.debit), credit: num(r.credit) })), openBal);
      const out: Record<string, unknown>[] = [
        ...(from ? [{ date: from, type: "", narration: "Opening balance", debit: null, credit: null, balance: openBal, side: openBal >= 0 ? "Payable" : "Recoverable" }] : []),
        ...withBal.map((r) => ({ ...r, side: r.balance >= 0 ? "Payable" : "Recoverable" })),
      ];
      const closing = withBal.length ? withBal[withBal.length - 1].balance : openBal;
      return {
        ...base,
        title: `Staff Ledger - ${staff.name} (${staff.staffCode})`,
        subtitle: `${from ? dmy(from) : "Start"} to ${to ? dmy(to) : "Today"} | Closing: ${closing.toFixed(2)} ${closing >= 0 ? "payable to staff" : "recoverable from staff"}`,
        columns: [C("date", "Date", "date"), C("type", "Type"), C("narration", "Particulars", "text", 3), C("credit", "Earned (Cr)", "money"), C("debit", "Paid/Given (Dr)", "money"), C("balance", "Balance", "money"), C("side", "")],
        rows: out,
        totals: { narration: "TOTAL", credit: sum(withBal, "credit"), debit: sum(withBal, "debit"), balance: closing },
      };
    }
  }
  throw new HttpError(404, "Unknown report");
}

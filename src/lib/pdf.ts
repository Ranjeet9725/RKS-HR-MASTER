// Salary slip and leave form PDFs (pdf-lib, standard fonts).
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { prisma } from "./db";
import { embedLogo, pdfSafe } from "./export";
import { slipFormula, amountInWords } from "./slip-formula";
import { dmy, maskAadhaar, monthLabel, num } from "./util";

const NAVY = rgb(0.06, 0.13, 0.3);
const GOLD = rgb(0.79, 0.63, 0.2);
const GREY = rgb(0.4, 0.4, 0.4);
const money = (n: unknown) => num(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Ctx = { page: PDFPage; font: PDFFont; bold: PDFFont };
function text(c: Ctx, s: string, x: number, y: number, size = 9, b = false, color = rgb(0, 0, 0)) {
  c.page.drawText(pdfSafe(s), { x, y, size, font: b ? c.bold : c.font, color });
}
function right(c: Ctx, s: string, xr: number, y: number, size = 9, b = false) {
  const f = b ? c.bold : c.font;
  const t = pdfSafe(s);
  c.page.drawText(t, { x: xr - f.widthOfTextAtSize(t, size), y, size, font: f });
}

async function header(doc: PDFDocument, c: Ctx, company: { name: string; address: string | null; phone: string | null; logo: string | null }, title: string) {
  const W = 595;
  let x = 40;
  const logo = await embedLogo(doc, company.logo);
  if (logo) {
    const s = 44 / logo.height;
    c.page.drawImage(logo, { x, y: 770, width: logo.width * s, height: 44 });
    x += logo.width * s + 10;
  }
  text(c, company.name, x, 798, 16, true, NAVY);
  if (company.address) text(c, company.address, x, 784, 9, false, GREY);
  if (company.phone) text(c, "Phone: " + company.phone, x, 772, 9, false, GREY);
  c.page.drawRectangle({ x: 40, y: 760, width: W - 80, height: 2, color: GOLD });
  c.page.drawRectangle({ x: 40, y: 732, width: W - 80, height: 22, color: NAVY });
  const t = pdfSafe(title);
  c.page.drawText(t, { x: (W - c.bold.widthOfTextAtSize(t, 12)) / 2, y: 739, size: 12, font: c.bold, color: rgb(1, 1, 1) });
}

export async function salarySlipPdf(payslipIds: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const slips = await prisma.payslip.findMany({
    where: { id: { in: payslipIds } },
    include: { staff: { include: { department: true } }, company: true, payments: { orderBy: { date: "asc" } } },
    orderBy: { staff: { staffCode: "asc" } },
  });
  for (const p of slips) {
    const page = doc.addPage([595, 842]);
    const c: Ctx = { page, font, bold };
    await header(doc, c, p.company, `SALARY SLIP - ${monthLabel(p.year, p.month).toUpperCase()}`);
    // employee details
    const s = p.staff;
    const left: [string, string][] = [
      ["Employee Name", s.name], ["Staff ID", s.staffCode], ["Department", s.department?.name ?? "-"], ["Designation", s.designation ?? "-"],
    ];
    const rightCol: [string, string][] = [
      ["Date of Joining", dmy(s.joiningDate)], ["Bank A/c", s.bankAccount ? `${s.bankName ?? ""} ${s.bankAccount}` : "-"], ["UAN / PAN", `${s.uan ?? "-"} / ${s.pan ?? "-"}`], ["Salary Type", p.salaryType === "DAILY" ? "Daily wage" : "Monthly"],
    ];
    let y = 712;
    left.forEach(([k, v], i) => {
      text(c, k, 45, y - i * 15, 8.5, false, GREY);
      text(c, v, 140, y - i * 15, 9, true);
    });
    rightCol.forEach(([k, v], i) => {
      text(c, k, 310, y - i * 15, 8.5, false, GREY);
      text(c, v, 400, y - i * 15, 9, true);
    });
    y -= 70;
    // attendance strip
    const att: [string, string][] = [
      ["Days in month", String(p.daysInMonth)], ["Present", num(p.presentDays).toString()], ["Half days", String(p.halfDays)], ["Weekly off", String(p.weeklyOffs)],
      ["Holidays", String(p.holidays)], ["Paid leave", num(p.paidLeaveDays).toString()], ["Unpaid leave", num(p.unpaidLeaveDays).toString()],
      ["Absent", num(p.absentDays).toString()], ["Payable days", num(p.payableDays).toString()], ["OT hours", num(p.otHours).toString()],
    ];
    page.drawRectangle({ x: 40, y: y - 38, width: 515, height: 44, borderColor: GOLD, borderWidth: 1, color: rgb(0.99, 0.97, 0.9) });
    const cw = 515 / att.length;
    att.forEach(([k, v], i) => {
      const cx = 40 + i * cw;
      const kt = pdfSafe(k);
      page.drawText(kt, { x: cx + (cw - font.widthOfTextAtSize(kt, 7)) / 2, y: y - 8, size: 7, font, color: GREY });
      page.drawText(v, { x: cx + (cw - bold.widthOfTextAtSize(v, 11)) / 2, y: y - 27, size: 11, font: bold, color: NAVY });
    });
    y -= 58;
    // earnings / deductions
    const earn: [string, number][] = [
      [p.salaryType === "DAILY" ? "Basic (rate x days)" : "Basic", num(p.basic)], ["HRA", num(p.hra)], ["Conveyance", num(p.conveyance)], ["Other allowance", num(p.otherAllowance)],
      [`Overtime (${num(p.otHours)} h x ${money(p.otRate)})`, num(p.otAmount)], ["Bonus / Addition", num(p.bonus)],
    ];
    const ded: [string, number][] = [["Leave / absent deduction", num(p.leaveDeduction)], ["Advance recovery", num(p.advanceDeduction)], ["Loan recovery", num(p.loanDeduction)], ["Other deduction", num(p.otherDeduction)], [p.lateNote ? `Late in / early out (${p.lateNote})` : "Late in / early out", num(p.lateDeduction)]];
    page.drawRectangle({ x: 40, y: y - 4, width: 257, height: 18, color: NAVY });
    page.drawRectangle({ x: 298, y: y - 4, width: 257, height: 18, color: NAVY });
    page.drawText("EARNINGS", { x: 46, y: y + 1, size: 9, font: bold, color: rgb(1, 1, 1) });
    page.drawText("AMOUNT (Rs.)", { x: 222, y: y + 1, size: 9, font: bold, color: rgb(1, 1, 1) });
    page.drawText("DEDUCTIONS", { x: 304, y: y + 1, size: 9, font: bold, color: rgb(1, 1, 1) });
    page.drawText("AMOUNT (Rs.)", { x: 480, y: y + 1, size: 9, font: bold, color: rgb(1, 1, 1) });
    y -= 20;
    const rows = Math.max(earn.length, ded.length);
    for (let i = 0; i < rows; i++) {
      const ry = y - i * 16;
      if (i % 2) page.drawRectangle({ x: 40, y: ry - 4, width: 515, height: 16, color: rgb(0.95, 0.96, 0.98) });
      if (earn[i]) {
        text(c, earn[i][0], 46, ry, 9);
        right(c, money(earn[i][1]), 290, ry, 9);
      }
      if (ded[i]) {
        text(c, ded[i][0], 304, ry, 9);
        right(c, money(ded[i][1]), 548, ry, 9);
      }
    }
    y -= rows * 16 + 4;
    page.drawRectangle({ x: 40, y: y - 4, width: 515, height: 18, color: rgb(0.98, 0.94, 0.82) });
    text(c, "Gross Earnings", 46, y + 1, 9.5, true);
    right(c, money(p.grossEarnings), 290, y + 1, 9.5, true);
    text(c, "Total Deductions", 304, y + 1, 9.5, true);
    right(c, money(p.totalDeductions), 548, y + 1, 9.5, true);
    y -= 32;
    page.drawRectangle({ x: 40, y: y - 8, width: 515, height: 28, color: NAVY });
    text(c, "NET SALARY", 50, y + 1, 12, true, rgb(1, 1, 1));
    const net = "Rs. " + money(p.netSalary);
    page.drawText(net, { x: 548 - bold.widthOfTextAtSize(net, 14), y: y, size: 14, font: bold, color: GOLD });
    y -= 24;
    text(c, "In words: " + amountInWords(num(p.netSalary)), 45, y, 9, true);
    y -= 15;
    text(c, `Paid: Rs. ${money(p.paidAmount)}   Balance due: Rs. ${money(num(p.netSalary) - num(p.paidAmount))}   Status: ${p.status}`, 45, y, 9);
    if (p.payments.length) {
      y -= 13;
      text(c, "Payments: " + p.payments.map((x) => `${dmy(x.date)} ${x.mode} Rs. ${money(x.amount)}${x.reference ? " (" + x.reference + ")" : ""}`).join("; "), 45, y, 8, false, GREY);
    }
    // formula
    y -= 26;
    text(c, "HOW THIS SALARY IS CALCULATED", 45, y, 9.5, true, NAVY);
    page.drawRectangle({ x: 45, y: y - 4, width: 180, height: 1, color: GOLD });
    y -= 16;
    for (const line of slipFormula({
      salaryType: p.salaryType, daysInMonth: p.daysInMonth, payableDays: num(p.payableDays), basic: num(p.basic), hra: num(p.hra), conveyance: num(p.conveyance),
      otherAllowance: num(p.otherAllowance), otHours: num(p.otHours), otRate: num(p.otRate), otAmount: num(p.otAmount), bonus: num(p.bonus), grossEarnings: num(p.grossEarnings),
      leaveDeduction: num(p.leaveDeduction), advanceDeduction: num(p.advanceDeduction), loanDeduction: num(p.loanDeduction), otherDeduction: num(p.otherDeduction),
      totalDeductions: num(p.totalDeductions), netSalary: num(p.netSalary), lateDeduction: num(p.lateDeduction), salaryDivisor: p.salaryDivisor, rulesNote: p.rulesNote,
    })) {
      text(c, "- " + line, 50, y, 8.5);
      y -= 13;
    }
    if (p.remarks) {
      y -= 4;
      text(c, "Remarks: " + p.remarks, 45, y, 8.5, false, GREY);
    }
    // signatures
    text(c, "Employee signature", 50, 90, 9, false, GREY);
    text(c, "Authorised signatory", 430, 90, 9, false, GREY);
    page.drawRectangle({ x: 45, y: 104, width: 120, height: 0.7, color: GREY });
    page.drawRectangle({ x: 425, y: 104, width: 125, height: 0.7, color: GREY });
    text(c, `Computer generated salary slip - RKS HR MASTER - ${new Date().toLocaleString("en-IN")}`, 40, 40, 7, false, GREY);
  }
  return doc.save();
}

export async function leaveFormPdf(leaveId: string): Promise<Uint8Array> {
  const l = await prisma.leaveApplication.findUniqueOrThrow({ where: { id: leaveId }, include: { staff: { include: { department: true } }, leaveType: true, company: true } });
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595, 842]);
  const c: Ctx = { page, font, bold };
  await header(doc, c, l.company, "LEAVE APPLICATION FORM");
  const decider = l.decidedById ? await prisma.user.findUnique({ where: { id: l.decidedById } }) : null;
  const rows: [string, string][] = [
    ["Application No.", l.id.slice(-8).toUpperCase()], ["Applied on", dmy(l.createdAt)], ["Employee name", l.staff.name], ["Staff ID", l.staff.staffCode],
    ["Department", l.staff.department?.name ?? "-"], ["Designation", l.staff.designation ?? "-"], ["Aadhaar", maskAadhaar(l.staff.aadhaar) || "-"],
    ["Leave type", `${l.leaveType.name} (${l.leaveType.code}) - ${l.leaveType.paid ? "Paid" : "Unpaid"}`],
    ["From date", dmy(l.fromDate)], ["To date", dmy(l.toDate)], ["Half day", l.halfDay ? "Yes" : "No"], ["Number of days (working)", String(num(l.days))],
    ["Reason", l.reason], ["Status", l.status], ["Decision by", decider?.name ?? "-"], ["Decision date", l.decidedAt ? dmy(l.decidedAt) : "-"], ["Remarks", l.decisionNote ?? "-"],
  ];
  let y = 700;
  for (const [k, v] of rows) {
    page.drawRectangle({ x: 40, y: y - 6, width: 515, height: 22, borderColor: rgb(0.85, 0.85, 0.85), borderWidth: 0.6 });
    text(c, k, 48, y, 9.5, false, GREY);
    text(c, v.length > 70 ? v.slice(0, 70) + "..." : v, 210, y, 10, true);
    y -= 22;
  }
  text(c, "Employee signature", 50, 150, 9, false, GREY);
  text(c, "HR / Approver signature", 410, 150, 9, false, GREY);
  page.drawRectangle({ x: 45, y: 164, width: 120, height: 0.7, color: GREY });
  page.drawRectangle({ x: 405, y: 164, width: 145, height: 0.7, color: GREY });
  text(c, `Computer generated - RKS HR MASTER - ${new Date().toLocaleString("en-IN")}`, 40, 40, 7, false, GREY);
  return doc.save();
}

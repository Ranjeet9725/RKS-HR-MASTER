// HR letters & forms: templates with {{placeholders}}, filled from staff + company data, printed on letterhead.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { prisma } from "./db";
import { embedLogo, pdfSafe } from "./export";
import { dmy, num, round2 } from "./util";

export const CATEGORIES = ["JOINING", "APPOINTMENT", "TERMINATION", "OVERTIME", "WARNING", "EXPERIENCE", "INCREMENT", "NOTICE", "OTHER"] as const;

export const AUTO_FIELDS: Record<string, string> = {
  date: "Today's date",
  companyName: "Company name",
  companyAddress: "Company address",
  name: "Staff name",
  staffCode: "Staff ID",
  fatherName: "Father's name",
  address: "Staff address",
  phone: "Staff phone",
  designation: "Designation",
  department: "Department",
  joiningDate: "Joining date",
  leavingDate: "Leaving date",
  basicSalary: "Basic / daily rate",
  monthlyGross: "Monthly fixed salary",
  salaryType: "Salary type",
};

export const DEFAULT_TEMPLATES: { name: string; category: string; title: string; forStaff: boolean; body: string }[] = [
  {
    name: "Joining Letter", category: "JOINING", title: "JOINING LETTER", forStaff: true,
    body: `Date: {{date}}

To,
{{name}} (Staff ID: {{staffCode}})
{{address}}

Subject: Joining confirmation

Dear {{name}},

We are pleased to confirm that you have joined {{companyName}} as {{designation}} in the {{department}} department on {{joiningDate}}.

Your reporting time is {{reportingTime}}. Please submit copies of your Aadhaar, PAN, bank passbook and two photographs to the HR department.

We welcome you to the team and wish you a successful career with us.

For {{companyName}}

Authorised Signatory`,
  },
  {
    name: "Appointment Letter", category: "APPOINTMENT", title: "APPOINTMENT LETTER", forStaff: true,
    body: `Date: {{date}}

To,
{{name}}, S/o / D/o {{fatherName}}
{{address}}

Subject: Appointment as {{designation}}

Dear {{name}},

With reference to your application and interview, we are pleased to appoint you as {{designation}} in the {{department}} department of {{companyName}} on the following terms:

1. Date of joining: {{joiningDate}}
2. Salary: {{monthlyGross}} per month ({{salaryType}}), as per company salary structure.
3. Probation period: {{probationMonths}} months from the date of joining.
4. Working hours and weekly off: as per company rules.
5. Notice period: {{noticeDays}} days from either side, or salary in lieu of notice.
6. You will follow all rules and regulations of the company as amended from time to time.

Please sign the duplicate copy of this letter as a token of your acceptance.

For {{companyName}}

Authorised Signatory

I accept the above terms and conditions.

Signature: ____________________     Date: ____________`,
  },
  {
    name: "Termination Letter", category: "TERMINATION", title: "TERMINATION LETTER", forStaff: true,
    body: `Date: {{date}}

To,
{{name}} (Staff ID: {{staffCode}})
{{designation}}, {{department}}

Subject: Termination of employment

Dear {{name}},

This is to inform you that your services with {{companyName}} are terminated with effect from {{lastWorkingDate}} for the following reason:

{{reason}}

Your full and final settlement, after adjusting any advance or loan outstanding, will be processed as per company policy. Please return all company property (ID card, tools, documents) to the HR department.

For {{companyName}}

Authorised Signatory`,
  },
  {
    name: "Overtime Authorisation Form", category: "OVERTIME", title: "OVERTIME AUTHORISATION FORM", forStaff: true,
    body: `Date: {{date}}

Employee name: {{name}}          Staff ID: {{staffCode}}
Department: {{department}}       Designation: {{designation}}

Overtime date: {{otDate}}
From time: {{fromTime}}          To time: {{toTime}}
Total OT hours: {{otHours}}
Work / reason for overtime: {{otReason}}

Requested by (Supervisor): ____________________

Approved by (Manager / HR): ____________________

Employee signature: ____________________

Note: OT will be paid as per company OT rate along with the monthly salary.`,
  },
  {
    name: "Warning Letter", category: "WARNING", title: "WARNING LETTER", forStaff: true,
    body: `Date: {{date}}

To,
{{name}} (Staff ID: {{staffCode}})
{{designation}}, {{department}}

Subject: Warning

Dear {{name}},

It has been observed that {{issue}}.

This behaviour is against company rules. You are hereby warned to be careful in future. Any repetition may lead to strict disciplinary action including termination.

For {{companyName}}

Authorised Signatory

Received by: ____________________`,
  },
  {
    name: "Experience / Relieving Letter", category: "EXPERIENCE", title: "EXPERIENCE CERTIFICATE", forStaff: true,
    body: `Date: {{date}}

TO WHOMSOEVER IT MAY CONCERN

This is to certify that {{name}}, S/o / D/o {{fatherName}}, worked with {{companyName}} as {{designation}} in the {{department}} department from {{joiningDate}} to {{leavingDate}}.

During this period his / her conduct and work were found to be {{conduct}}. He / she has been relieved from duties and has no dues pending with the company.

We wish him / her success in future.

For {{companyName}}

Authorised Signatory`,
  },
  {
    name: "Salary Increment Letter", category: "INCREMENT", title: "SALARY INCREMENT LETTER", forStaff: true,
    body: `Date: {{date}}

To,
{{name}} (Staff ID: {{staffCode}})
{{designation}}, {{department}}

Subject: Salary increment

Dear {{name}},

In recognition of your performance, the management is pleased to revise your salary with effect from {{effectiveDate}}.

Present monthly salary: {{monthlyGross}}
Revised monthly salary: {{newSalary}}

All other terms and conditions of your employment remain the same. We look forward to your continued contribution.

For {{companyName}}

Authorised Signatory`,
  },
  {
    name: "Notice / New Rules Circular", category: "NOTICE", title: "NOTICE", forStaff: false,
    body: `Date: {{date}}

NOTICE TO ALL STAFF

Subject: {{subject}}

{{details}}

These rules are effective from {{effectiveDate}}. All staff are requested to follow them strictly.

For {{companyName}}

Authorised Signatory`,
  },
];

export async function ensureDefaultTemplates(companyId: string) {
  const n = await prisma.letterTemplate.count({ where: { companyId } });
  if (n) return;
  await prisma.letterTemplate.createMany({ data: DEFAULT_TEMPLATES.map((t) => ({ ...t, companyId })) });
}

export function placeholders(body: string) {
  return [...new Set([...body.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)].map((m) => m[1]))];
}

export async function autoValues(companyId: string, staffId?: string | null): Promise<Record<string, string>> {
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const v: Record<string, string> = { date: dmy(new Date()), companyName: c.name, companyAddress: c.address ?? "" };
  if (staffId) {
    const s = await prisma.staff.findFirst({ where: { id: staffId, companyId }, include: { department: true } });
    if (s) {
      const gross = s.salaryType === "MONTHLY" ? round2(num(s.basicSalary) + num(s.hra) + num(s.conveyance) + num(s.otherAllowance)) : num(s.basicSalary);
      Object.assign(v, {
        name: s.name, staffCode: s.staffCode, fatherName: s.fatherName ?? "", address: s.address ?? "", phone: s.phone ?? "", designation: s.designation ?? "",
        department: s.department?.name ?? "", joiningDate: dmy(s.joiningDate), leavingDate: s.leavingDate ? dmy(s.leavingDate) : "", basicSalary: `Rs. ${num(s.basicSalary).toLocaleString("en-IN")}`,
        monthlyGross: s.salaryType === "MONTHLY" ? `Rs. ${gross.toLocaleString("en-IN")}` : `Rs. ${gross.toLocaleString("en-IN")} per day`, salaryType: s.salaryType === "MONTHLY" ? "Monthly" : "Daily wage",
      });
    }
  }
  return v;
}

export function fill(body: string, values: Record<string, string>) {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => (values[k] !== undefined && values[k] !== "" ? values[k] : "________"));
}

/** Letterhead PDF with word-wrapped body (multi-page). */
export async function letterPdf(companyId: string, title: string, body: string, refNo?: string): Promise<Uint8Array> {
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await embedLogo(doc, c.logo);
  const NAVY = rgb(0.06, 0.13, 0.3), GOLD = rgb(0.79, 0.63, 0.2), GREY = rgb(0.4, 0.4, 0.4);
  const W = 595, H = 842, M = 56, size = 11, lh = 16;
  let page = doc.addPage([W, H]);
  let y = 0;
  const head = () => {
    let x = M;
    if (logo) {
      const s = 46 / logo.height;
      page.drawImage(logo, { x, y: H - 40 - 46, width: logo.width * s, height: 46 });
      x += logo.width * s + 12;
    }
    page.drawText(pdfSafe(c.name), { x, y: H - 58, size: 17, font: bold, color: NAVY });
    const sub = [c.address, c.phone ? "Phone: " + c.phone : null, c.email].filter(Boolean).join("  |  ");
    if (sub) page.drawText(pdfSafe(sub).slice(0, 110), { x, y: H - 74, size: 8.5, font, color: GREY });
    page.drawRectangle({ x: M, y: H - 96, width: W - 2 * M, height: 2, color: GOLD });
    y = H - 120;
    page.drawText(`Page ${doc.getPageCount()}`, { x: W - M - 30, y: 28, size: 8, font, color: GREY });
  };
  head();
  if (refNo) {
    page.drawText(pdfSafe("Ref: " + refNo), { x: M, y, size: 9, font, color: GREY });
    y -= 20;
  }
  const t = pdfSafe(title);
  page.drawText(t, { x: (W - bold.widthOfTextAtSize(t, 14)) / 2, y, size: 14, font: bold, color: NAVY });
  y -= 30;
  const maxW = W - 2 * M;
  for (const para of pdfSafe(body).split("\n")) {
    const words = para.split(/(\s+)/);
    let line = "";
    const lines: string[] = [];
    for (const w of words) {
      if (font.widthOfTextAtSize(line + w, size) > maxW && line.trim()) {
        lines.push(line.trimEnd());
        line = w.trimStart();
      } else line += w;
    }
    lines.push(line);
    for (const l of lines) {
      if (y < 60) {
        page = doc.addPage([W, H]);
        head();
      }
      page.drawText(l, { x: M, y, size, font });
      y -= lh;
    }
  }
  return doc.save();
}

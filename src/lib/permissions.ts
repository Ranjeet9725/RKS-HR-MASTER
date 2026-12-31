export const ROLES = ["SUPER_ADMIN", "HR_ADMIN", "ACCOUNTANT", "STAFF"] as const;
export type RoleName = (typeof ROLES)[number];
export const ROLE_LABEL: Record<RoleName, string> = {
  SUPER_ADMIN: "Super Admin",
  HR_ADMIN: "HR Admin",
  ACCOUNTANT: "Accountant",
  STAFF: "Staff",
};

export const PERMISSIONS = {
  "dashboard.view": "View dashboard",
  "staff.view": "View staff",
  "staff.edit": "Add / edit staff",
  "staff.aadhaar": "See full Aadhaar number",
  "staff.import": "Bulk import staff",
  "attendance.view": "View attendance",
  "attendance.edit": "Mark attendance",
  "leave.view": "View leave",
  "leave.approve": "Approve / reject leave",
  "leave.settings": "Manage leave types",
  "payroll.view": "View payroll",
  "payroll.generate": "Generate / delete salary",
  "payroll.pay": "Record salary payments",
  "advance.edit": "Give advance / loan",
  "ledger.view": "View staff ledger",
  "reports.view": "Reports & export",
  "sheets.sync": "Google Sheets sync",
  "tally.view": "View Tally vouchers",
  "tally.post": "Prepare / export / post Tally vouchers",
  "integrations.edit": "Tally, WhatsApp & OTP settings",
  "documents.send": "Document library & WhatsApp send",
  "letters.manage": "HR letters & forms (templates, issue, print)",
  "chat.reply": "Staff chat (read & reply)",
  "settings.edit": "Company settings",
  "users.manage": "Manage users & permissions",
  "audit.view": "View activity log",
  "backup.manage": "Backup & restore",
} as const;
export type Permission = keyof typeof PERMISSIONS;

export const DEFAULT_PERMISSIONS: Record<Exclude<RoleName, "SUPER_ADMIN">, Permission[]> = {
  HR_ADMIN: [
    "dashboard.view", "staff.view", "staff.edit", "staff.aadhaar", "staff.import",
    "attendance.view", "attendance.edit", "leave.view", "leave.approve", "leave.settings",
    "payroll.view", "payroll.generate", "advance.edit", "ledger.view", "reports.view", "audit.view", "documents.send", "letters.manage", "chat.reply",
  ],
  ACCOUNTANT: [
    "dashboard.view", "staff.view", "attendance.view", "leave.view", "payroll.view", "payroll.generate",
    "payroll.pay", "advance.edit", "ledger.view", "reports.view", "sheets.sync", "tally.view", "tally.post", "documents.send", "chat.reply",
  ],
  STAFF: [],
};

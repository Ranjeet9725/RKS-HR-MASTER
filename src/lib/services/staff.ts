import { z } from "zod";
import { prisma } from "../db";
import { nextCounter } from "../audit";
import { HttpError, parseDate } from "../util";

const optStr = z.preprocess((v) => (v === null || v === undefined ? "" : String(v).trim()), z.string()).transform((v) => v || null);
const money = z.preprocess((v) => (v === "" || v === null || v === undefined ? 0 : Number(v)), z.number().min(0, "cannot be negative"));
const dateReq = z.preprocess((v) => (v instanceof Date ? v : parseDate(String(v ?? ""))), z.date({ error: "valid date required" }));
const dateOpt = z.preprocess((v) => (v ? parseDate(v instanceof Date ? v : String(v)) : null), z.date().nullable());

export const staffSchema = z.object({
  name: z.string().trim().min(2, "Name is required"),
  fatherName: optStr,
  gender: optStr,
  dob: dateOpt,
  phone: optStr.refine((v) => !v || /^[0-9+\- ]{7,15}$/.test(v), "invalid phone"),
  email: optStr.refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), "invalid email"),
  address: optStr,
  aadhaar: optStr.refine((v) => !v || /^\d{12}$/.test(v.replace(/\D/g, "")), "Aadhaar must be 12 digits").transform((v) => (v ? v.replace(/\D/g, "") : null)),
  pan: optStr.transform((v) => (v ? v.toUpperCase() : null)).refine((v) => !v || /^[A-Z]{5}\d{4}[A-Z]$/.test(v), "invalid PAN"),
  bankName: optStr,
  bankAccount: optStr,
  ifsc: optStr.transform((v) => (v ? v.toUpperCase() : null)),
  uan: optStr,
  esic: optStr,
  departmentId: optStr,
  designation: optStr,
  joiningDate: dateReq,
  leavingDate: dateOpt,
  status: z.enum(["ACTIVE", "INACTIVE", "LEFT"]).default("ACTIVE"),
  salaryType: z.enum(["MONTHLY", "DAILY"]).default("MONTHLY"),
  basicSalary: money,
  hra: money,
  conveyance: money,
  otherAllowance: money,
  otRatePerHour: money,
  thumbNo: optStr,
  payMode: z.preprocess((v) => (v ? String(v).toUpperCase() : "CASH"), z.enum(["CASH", "BANK"])),
  groupId: optStr,
  contractorId: optStr,
  shiftId: optStr,
});
export type StaffInput = z.infer<typeof staffSchema>;

export async function createStaff(companyId: string, input: StaffInput) {
  return prisma.$transaction(async (tx) => {
    const company = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
    await checkRefs(tx, companyId, input);
    const n = await nextCounter(tx, companyId, "STAFF");
    const staffCode = `${company.code}-${String(n).padStart(4, "0")}`;
    return tx.staff.create({ data: { ...input, companyId, staffCode } });
  });
}

/** Staff list fields with Aadhaar removed or masked when the user lacks permission */
export function guardStaff<T extends { aadhaar?: string | null }>(s: T, canSeeAadhaar: boolean): T {
  if (canSeeAadhaar || !s.aadhaar) return s;
  const d = s.aadhaar.replace(/\D/g, "");
  return { ...s, aadhaar: "XXXX-XXXX-" + d.slice(-4) };
}

type Db = Pick<typeof prisma, "department" | "staffGroup" | "contractor" | "shift">;
/** Department / group / contractor / shift must belong to the same company */
export async function checkRefs(db: Db, companyId: string, input: Partial<StaffInput>) {
  if (input.departmentId && !(await db.department.findFirst({ where: { id: input.departmentId, companyId } }))) throw new HttpError(400, "Department not found");
  if (input.groupId && !(await db.staffGroup.findFirst({ where: { id: input.groupId, companyId } }))) throw new HttpError(400, "Group not found");
  if (input.contractorId && !(await db.contractor.findFirst({ where: { id: input.contractorId, companyId } }))) throw new HttpError(400, "Contractor not found");
  if (input.shiftId && !(await db.shift.findFirst({ where: { id: input.shiftId, companyId } }))) throw new HttpError(400, "Shift not found");
}
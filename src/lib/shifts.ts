// Resolves which shift / time-table rules apply to a staff member.
// Order: staff's own shift > group's shift > contractor's shift > company default shift > company weekly off.
import { prisma } from "./db";
import { num } from "./util";

export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type ShiftLike = {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  workHours: unknown;
  weeklyOffs: number[];
  otMultiplier: unknown;
  salaryDivisor: number;
  dailyPaidWeeklyOff: boolean;
  dailyPaidHolidays: boolean;
};

export interface StaffRules {
  shiftId: string | null;
  shiftName: string;
  source: "Staff" | "Group" | "Contractor" | "Default shift" | "Company";
  timing: string | null;
  weeklyOffs: number[];
  workHours: number;
  otMultiplier: number;
  salaryDivisor: number;
  dailyPaidWeeklyOff: boolean;
  dailyPaidHolidays: boolean;
}

export const shiftInclude = {
  shift: true,
  group: { include: { shift: true } },
  contractor: { include: { shift: true } },
} as const;

type StaffWithShift = {
  dutyHours?: unknown; // staff's own duty hours (overrides the shift's work hours)
  shift?: ShiftLike | null;
  group?: { shift?: ShiftLike | null } | null;
  contractor?: { shift?: ShiftLike | null } | null;
};

export function resolveRules(staff: StaffWithShift, companyWeeklyOff: number, defaultShift?: ShiftLike | null): StaffRules {
  const r = resolveShift(staff, companyWeeklyOff, defaultShift);
  const own = num(staff.dutyHours);
  return own > 0 ? { ...r, workHours: own } : r;
}

function resolveShift(staff: StaffWithShift, companyWeeklyOff: number, defaultShift?: ShiftLike | null): StaffRules {
  const pick: [ShiftLike | null | undefined, StaffRules["source"]][] = [
    [staff.shift, "Staff"],
    [staff.group?.shift, "Group"],
    [staff.contractor?.shift, "Contractor"],
    [defaultShift, "Default shift"],
  ];
  for (const [s, source] of pick) {
    if (s)
      return {
        shiftId: s.id,
        shiftName: s.name,
        source,
        timing: `${s.startTime}-${s.endTime}`,
        weeklyOffs: s.weeklyOffs,
        workHours: num(s.workHours) || 8,
        otMultiplier: num(s.otMultiplier) || 1,
        salaryDivisor: s.salaryDivisor || 0,
        dailyPaidWeeklyOff: s.dailyPaidWeeklyOff,
        dailyPaidHolidays: s.dailyPaidHolidays,
      };
  }
  return {
    shiftId: null,
    shiftName: "Company rules",
    source: "Company",
    timing: null,
    weeklyOffs: [companyWeeklyOff],
    workHours: 8,
    otMultiplier: 1,
    salaryDivisor: 0,
    dailyPaidWeeklyOff: false,
    dailyPaidHolidays: false,
  };
}

export async function defaultShift(companyId: string) {
  return prisma.shift.findFirst({ where: { companyId, isDefault: true } });
}

/** Rules for one staff member (loads what it needs). */
export async function rulesForStaff(staffId: string) {
  const s = await prisma.staff.findUniqueOrThrow({ where: { id: staffId }, include: { ...shiftInclude, company: true } });
  return resolveRules(s, s.company.weeklyOff, await defaultShift(s.companyId));
}

/** Short text printed on the slip and shown in payroll, e.g. "General 09:00-18:00 | W.Off Sun | 8h/day | OT x1.5 | 26-day basis" */
export function rulesNote(r: StaffRules, salaryType: string) {
  const parts = [r.shiftName + (r.timing ? ` ${r.timing}` : "")];
  parts.push(`W.Off ${r.weeklyOffs.length ? r.weeklyOffs.map((d) => DAY_SHORT[d]).join("+") : "none"}`);
  parts.push(`${r.workHours}h/day`);
  if (r.otMultiplier !== 1) parts.push(`OT x${r.otMultiplier}`);
  if (r.salaryDivisor) parts.push(`${r.salaryDivisor}-day basis`);
  if (salaryType === "DAILY") {
    if (r.dailyPaidWeeklyOff) parts.push("W.Off paid");
    if (r.dailyPaidHolidays) parts.push("Holiday paid");
  }
  return parts.join(" | ");
}

/** Payroll-calc inputs from rules */
export function calcRules(r: StaffRules) {
  return {
    weeklyOffDays: r.weeklyOffs,
    workHours: r.workHours,
    otMultiplier: r.otMultiplier,
    salaryDivisor: r.salaryDivisor,
    dailyPaidWeeklyOff: r.dailyPaidWeeklyOff,
    dailyPaidHolidays: r.dailyPaidHolidays,
  };
}

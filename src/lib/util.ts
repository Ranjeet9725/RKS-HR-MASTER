// Small shared helpers: money rounding, dates (all stored as UTC midnight), formatting.

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "number" ? v : Number(String(v));
  return Number.isFinite(n) ? n : 0;
};

export const inr = (n: unknown) =>
  "₹" + num(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** For PDFs (standard fonts have no ₹ glyph) */
export const rs = (n: unknown) =>
  "Rs. " + num(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "2026-12-05" -> Date at UTC midnight */
export function parseDate(s: string | Date | null | undefined): Date | null {
  if (!s) return null;
  if (s instanceof Date) return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()));
  const m = String(s).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const d2 = String(s).trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/yyyy
  if (d2) return new Date(Date.UTC(+d2[3], +d2[2] - 1, +d2[1]));
  return null;
}
export const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
export const dmy = (d: Date | string | null | undefined) => {
  if (!d) return "";
  const x = typeof d === "string" ? parseDate(d) : d;
  if (!x) return "";
  return `${String(x.getUTCDate()).padStart(2, "0")}-${String(x.getUTCMonth() + 1).padStart(2, "0")}-${x.getUTCFullYear()}`;
};
export const todayUTC = () => parseDate(new Date().toLocaleDateString("en-CA"))!;
export const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const monthStart = (year: number, month: number) => new Date(Date.UTC(year, month - 1, 1));
export const monthEnd = (year: number, month: number) => new Date(Date.UTC(year, month - 1, daysInMonth(year, month)));
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLabel = (year: number, month: number) => `${MONTHS[month - 1]} ${year}`;
export function eachDay(from: Date, to: Date): Date[] {
  const out: Date[] = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 86400000) out.push(new Date(t));
  return out;
}

export function maskAadhaar(a?: string | null) {
  if (!a) return "";
  const d = a.replace(/\D/g, "");
  return d.length >= 4 ? "XXXX-XXXX-" + d.slice(-4) : "XXXX";
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

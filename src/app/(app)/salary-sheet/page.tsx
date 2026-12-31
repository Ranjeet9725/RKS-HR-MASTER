"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useApi, Spinner, Empty, ErrorBox, apiFetch, toast, MONTHS } from "@/components/ui";
import { usePerms } from "@/components/usePerms";

type Calc = { monthDay: number; working: number; salaryAmt: number; addi: number; lessAmt: number; other: number; advance: number; total: number; ot: number; otAmt: number; payable: number; tallyAmt: number };
type Row = {
  staffId: string; staffCode: string; name: string; thumbNo: string | null; group: string; contractor: string; payMode: string; locked: boolean; salary: number; salaryType: string;
  shiftHours: number; sundayDefault: string;
  sundayNote: string; dutyHours: number | null; workingDays: number | null; addition: number; lessHours: number; lateDeduction: number; lateNote: string;
  advance: number | null; otHours: number | null; otherDeduction: number; remarks: string;
  calc: Calc;
};
// what the user types; "" = automatic (attendance / shift / advance register)
type Edit = Record<"sundayNote" | "dutyHours" | "workingDays" | "addition" | "lessHours" | "advance" | "otHours" | "otherDeduction" | "remarks", string>;
const toEdit = (r: Row): Edit => ({
  sundayNote: r.sundayNote, dutyHours: r.dutyHours == null ? "" : String(r.dutyHours), workingDays: r.workingDays == null ? "" : String(r.workingDays),
  addition: r.addition ? String(r.addition) : "", lessHours: r.lessHours ? String(r.lessHours) : "", advance: r.advance == null ? "" : String(r.advance),
  otHours: r.otHours == null ? "" : String(r.otHours), otherDeduction: r.otherDeduction ? String(r.otherDeduction) : "", remarks: r.remarks,
});
const rs = (n: number) => (n ? Math.round(n).toLocaleString("en-IN") : "0");

export default function SalarySheetEntries() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [grp, setGrp] = useState("");
  const [con, setCon] = useState("");
  const masters = useApi<{ groups: { id: string; name: string }[]; contractors: { id: string; name: string }[] }>("/api/masters");
  const { data, error, loading, reload } = useApi<Row[]>(`/api/payroll/adjustments?year=${year}&month=${month}&groupId=${grp}&contractorId=${con}`);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const canEdit = usePerms().has("payroll.generate");
  const rows = useMemo(() => data || [], [data]);
  useEffect(() => {
    setEdits(Object.fromEntries(rows.map((r) => [r.staffId, toEdit(r)])));
    setChanged(new Set());
  }, [rows]);
  const upd = (id: string, k: keyof Edit, v: string) => {
    setEdits((e) => ({ ...e, [id]: { ...e[id], [k]: v } }));
    setChanged((c) => new Set(c).add(id));
  };
  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    const list = rows.filter((r) => changed.has(r.staffId)).map((r) => {
      const x = edits[r.staffId];
      const nz = (v: string) => (v.trim() === "" ? 0 : Number(v));
      return {
        staffId: r.staffId, sundayNote: x.sundayNote, dutyHours: x.dutyHours, workingDays: x.workingDays, addition: nz(x.addition), lessHours: nz(x.lessHours),
        lateDeduction: r.lateDeduction, lateNote: r.lateNote, advance: x.advance, otHours: x.otHours, otherDeduction: nz(x.otherDeduction), remarks: x.remarks,
      };
    });
    if (!list.length) return toast("No changes to save", "err");
    setBusy(true);
    try {
      const r = await apiFetch<{ saved: number }>("/api/payroll/adjustments", { body: { year, month, rows: list } });
      toast(`Saved ${r.saved} rows - amounts recalculated`);
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  const total = (k: keyof Calc) => rows.reduce((a, r) => a + (r.calc[k] || 0), 0);
  const inp = (r: Row, k: keyof Edit, placeholder: string, w = "w-16", text = false) => (
    <input
      type={text ? "text" : "number"} min={0} step="any" className={`input ${w} px-1 py-0.5 text-right text-xs`} disabled={!canEdit || r.locked}
      value={edits[r.staffId]?.[k] ?? ""} placeholder={placeholder} onChange={(e) => upd(r.staffId, k, e.target.value)}
    />
  );
  const calcCell = (r: Row, v: number, bold = false) => (
    <td className={`text-right tabular-nums ${bold ? "font-semibold" : ""} ${changed.has(r.staffId) ? "text-slate-400" : ""}`}>{rs(v)}</td>
  );
  return (
    <form onSubmit={save} data-hotkey-save className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="mr-auto">
          <h1 className="page-title">Salary Sheet</h1>
          <p className="text-sm text-slate-500">
            White boxes you type; grey text in a box = automatic (attendance / shift / advance register). Save (Ctrl+S) to recalculate. Then run salary in <Link className="underline" href="/payroll">Payroll</Link>; print / Excel from <Link className="underline" href="/reports">Reports → Salary Sheet</Link>.
          </p>
        </div>
        <select className="input w-32" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <input type="number" className="input w-24" value={year} onChange={(e) => setYear(Number(e.target.value))} />
        <select className="input w-40" value={grp} onChange={(e) => setGrp(e.target.value)}>
          <option value="">All groups</option>
          {masters.data?.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select className="input w-40" value={con} onChange={(e) => setCon(e.target.value)}>
          <option value="">All contractors</option>
          {masters.data?.contractors.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        {canEdit && <button className="btn-primary" disabled={busy || !changed.size}>Save {changed.size ? `(${changed.size})` : ""} (Ctrl+S)</button>}
      </div>
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-600 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-300">
        Salary Amt = Salary ÷ Month Day × Working Day &nbsp;|&nbsp; Less Amount = less hours × Salary ÷ Month Day ÷ Duty Hours &nbsp;|&nbsp; Total = Salary Amt + Addi − Less − Advance − Other &nbsp;|&nbsp;
        OT Amount = OT hours × Salary ÷ Month Day ÷ Duty Hours (× shift OT rate) &nbsp;|&nbsp; Payable = Total + OT Amount &nbsp;|&nbsp; Tally Entry = Payable + Advance. Amounts are rounded to whole rupees.
      </div>
      <ErrorBox text={error} />
      <div className="card overflow-x-auto p-0">
        {loading && !data ? <Spinner /> : !rows.length ? <Empty text="No staff for this month." /> : (
          <table className="table text-xs">
            <thead>
              <tr className="whitespace-nowrap">
                <th>Thum</th><th>Sr</th><th>Name</th><th>Group</th><th>Sunday ON/Off</th><th className="text-right">Month Day</th><th>Duty Hours</th><th>Bank Cash</th>
                <th className="text-right">Salary</th><th>Working Day</th><th className="text-right">Salary Amt</th><th>Addi</th><th>Less hrs (in/out)</th><th className="text-right">Amount</th>
                <th>Advance</th><th className="text-right">Total salary</th><th>Over time</th><th className="text-right">OT Amount</th><th className="text-right">Payble salary</th>
                <th className="text-right">Tally Entry</th><th>Other cut</th><th>Remark</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.staffId} className={changed.has(r.staffId) ? "bg-gold-50 dark:bg-navy-800" : r.locked ? "opacity-80" : ""}>
                  <td>{r.thumbNo || "-"}</td>
                  <td>{i + 1}</td>
                  <td className="whitespace-nowrap">
                    <div className="font-medium">{r.name}</div>
                    <div className="font-mono text-[10px] text-slate-500">{r.staffCode}{r.locked && " · salary generated"}</div>
                  </td>
                  <td className="whitespace-nowrap">{r.group || r.contractor || "-"}</td>
                  <td>{inp(r, "sundayNote", r.sundayDefault, "w-20", true)}</td>
                  <td className="text-right">{r.calc.monthDay}</td>
                  <td>{inp(r, "dutyHours", String(r.shiftHours), "w-12")}</td>
                  <td>{r.payMode === "BANK" ? "Bank" : "Cash"}</td>
                  <td className="text-right tabular-nums">{rs(r.salary)}</td>
                  <td>{inp(r, "workingDays", String(r.calc.working), "w-14")}</td>
                  {calcCell(r, r.calc.salaryAmt)}
                  <td>{inp(r, "addition", "0", "w-16")}</td>
                  <td>{inp(r, "lessHours", "0", "w-12")}</td>
                  {calcCell(r, r.calc.lessAmt)}
                  <td>{inp(r, "advance", String(Math.round(r.calc.advance)), "w-16")}</td>
                  {calcCell(r, r.calc.total)}
                  <td>{inp(r, "otHours", String(r.calc.ot), "w-12")}</td>
                  {calcCell(r, r.calc.otAmt)}
                  {calcCell(r, r.calc.payable, true)}
                  {calcCell(r, r.calc.tallyAmt)}
                  <td>{inp(r, "otherDeduction", "0", "w-14")}</td>
                  <td>{inp(r, "remarks", "", "w-28", true)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td colSpan={10}>TOTAL ({rows.length} staff)</td>
                <td className="text-right">{rs(total("salaryAmt"))}</td><td className="text-right">{rs(total("addi"))}</td><td></td><td className="text-right">{rs(total("lessAmt"))}</td>
                <td className="text-right">{rs(total("advance"))}</td><td className="text-right">{rs(total("total"))}</td><td className="text-right">{total("ot")}</td><td className="text-right">{rs(total("otAmt"))}</td>
                <td className="text-right">{rs(total("payable"))}</td><td className="text-right">{rs(total("tallyAmt"))}</td><td></td><td></td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
      {changed.size > 0 && <p className="text-xs text-slate-500">Grey amounts in yellow rows are old until you save.</p>}
    </form>
  );
}

"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useApi, Spinner, Empty, ErrorBox, apiFetch, toast, MONTHS } from "@/components/ui";
import { usePerms } from "@/components/usePerms";

type Row = { staffId: string; staffCode: string; name: string; thumbNo: string | null; group: string; contractor: string; locked: boolean; addition: number; lateDeduction: number; lateNote: string; otherDeduction: number; remarks: string };

export default function SalarySheetEntries() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [grp, setGrp] = useState("");
  const [con, setCon] = useState("");
  const masters = useApi<{ groups: { id: string; name: string }[]; contractors: { id: string; name: string }[] }>("/api/masters");
  const { data, error, loading, reload } = useApi<Row[]>(`/api/payroll/adjustments?year=${year}&month=${month}&groupId=${grp}&contractorId=${con}`);
  const [rows, setRows] = useState<Row[]>([]);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const canEdit = usePerms().has("payroll.generate");
  useEffect(() => {
    setRows(data || []);
    setChanged(new Set());
  }, [data]);
  const upd = (i: number, k: keyof Row, v: string) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: k === "lateNote" || k === "remarks" ? v : Number(v) || 0 } : r)));
    setChanged((c) => new Set(c).add(rows[i].staffId));
  };
  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    const list = rows.filter((r) => changed.has(r.staffId));
    if (!list.length) return toast("No changes to save", "err");
    setBusy(true);
    try {
      const r = await apiFetch<{ saved: number }>("/api/payroll/adjustments", { body: { year, month, rows: list } });
      toast(`Saved ${r.saved} rows`);
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  const num = (i: number, k: keyof Row, r: Row) => (
    <input type="number" min={0} step="0.01" className="input w-24 py-1 text-right" disabled={!canEdit || r.locked} value={String(r[k] || "")} onChange={(e) => upd(i, k, e.target.value)} />
  );
  return (
    <form onSubmit={save} data-hotkey-save className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="mr-auto">
          <h1 className="page-title">Salary Sheet Entries</h1>
          <p className="text-sm text-slate-500">Fill Addi, late in / early out cut and remarks before running salary. Bulk and single salary use these. Full sheet: <Link className="underline" href="/reports">Reports → Salary Sheet</Link>.</p>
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
      <ErrorBox text={error} />
      <div className="card overflow-x-auto">
        {loading && !data ? <Spinner /> : !rows.length ? <Empty text="No staff for this month." /> : (
          <table className="table">
            <thead>
              <tr>
                <th>Thum</th><th>Name</th><th>Group / Contractor</th><th className="text-right">Addi (₹)</th><th className="text-right">Less: late / early (₹)</th><th>Less note (In/Out time)</th><th className="text-right">Other cut (₹)</th><th>Remark</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.staffId} className={changed.has(r.staffId) ? "bg-gold-50 dark:bg-navy-800" : ""}>
                  <td>{r.thumbNo || "-"}</td>
                  <td>
                    <div className="font-medium">{r.name}</div>
                    <div className="font-mono text-xs text-slate-500">{r.staffCode}{r.locked && " · salary generated"}</div>
                  </td>
                  <td className="text-xs">{[r.group, r.contractor].filter(Boolean).join(" / ") || "-"}</td>
                  <td className="text-right">{num(i, "addition", r)}</td>
                  <td className="text-right">{num(i, "lateDeduction", r)}</td>
                  <td><input className="input w-40 py-1" disabled={!canEdit || r.locked} value={r.lateNote} onChange={(e) => upd(i, "lateNote", e.target.value)} placeholder="e.g. 3 late, 2h 10m" /></td>
                  <td className="text-right">{num(i, "otherDeduction", r)}</td>
                  <td><input className="input w-40 py-1" disabled={!canEdit || r.locked} value={r.remarks} onChange={(e) => upd(i, "remarks", e.target.value)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </form>
  );
}

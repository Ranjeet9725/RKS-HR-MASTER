"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi, Spinner, ErrorBox, Empty, apiFetch, toast, MONTHS, ExportButtons } from "@/components/ui";
import { usePerms } from "@/components/usePerms";

type Cell = { status: string; ot: number; remarks?: string | null; leave?: boolean };
type StaffRow = { id: string; staffCode: string; name: string; department: string; joiningDate: string; leavingDate: string | null; locked: boolean; weeklyOffs: number[]; shift: string; group: string; contractor: string; cells: Record<string, Cell> };
type Grid = { year: number; month: number; days: number; weeklyOff: number; holidays: { date: string; name: string }[]; staff: StaffRow[] };

const CODES: Record<string, { code: string; cls: string; label: string }> = {
  PRESENT: { code: "P", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200", label: "Present" },
  ABSENT: { code: "A", cls: "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-200", label: "Absent" },
  HALF_DAY: { code: "H", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200", label: "Half day" },
  WEEKLY_OFF: { code: "WO", cls: "bg-slate-200 text-slate-700 dark:bg-navy-700 dark:text-slate-200", label: "Weekly off" },
  HOLIDAY: { code: "HO", cls: "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200", label: "Holiday" },
  PAID_LEAVE: { code: "PL", cls: "bg-gold-200 text-gold-700 dark:bg-gold-700 dark:text-gold-100", label: "Paid leave" },
  UNPAID_LEAVE: { code: "UL", cls: "bg-rose-200 text-rose-800 dark:bg-rose-900 dark:text-rose-200", label: "Unpaid leave" },
};
const pad = (n: number) => String(n).padStart(2, "0");

export default function AttendancePage() {
  const perms = usePerms();
  const canEdit = perms.has("attendance.edit");
  const now = new Date();
  const [tab, setTab] = useState<"daily" | "grid">("daily");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [date, setDate] = useState(now.toLocaleDateString("en-CA"));
  const [dept, setDept] = useState("");
  const depts = useApi<{ id: string; name: string }[]>("/api/departments");
  const masters = useApi<{ groups: { id: string; name: string }[]; contractors: { id: string; name: string }[] }>("/api/masters");
  const [grp, setGrp] = useState("");
  const [con, setCon] = useState("");
  const gy = tab === "daily" ? Number(date.slice(0, 4)) : year;
  const gm = tab === "daily" ? Number(date.slice(5, 7)) : month;
  const { data, error, loading, reload } = useApi<Grid>(`/api/attendance?year=${gy}&month=${gm}&departmentId=${dept}&groupId=${grp}&contractorId=${con}`);
  const [dirty, setDirty] = useState<Record<string, { status: string; ot: number; remarks?: string }>>({});
  const [brush, setBrush] = useState("PRESENT");
  const [saving, setSaving] = useState(false);
  useEffect(() => setDirty({}), [gy, gm, dept, grp, con]);

  const holidayMap = useMemo(() => new Map((data?.holidays || []).map((h) => [h.date, h.name])), [data]);
  const key = (sid: string, d: number) => `${sid}|${d}`;
  const dateOf = (d: number) => `${gy}-${pad(gm)}-${pad(d)}`;
  // weekly off comes from the staff's own shift rules (same order as payroll: weekly off, then holiday)
  const autoStatus = (d: number, s?: StaffRow) => {
    const ds = dateOf(d);
    const wd = new Date(ds + "T00:00:00Z").getUTCDay();
    if (s ? s.weeklyOffs.includes(wd) : wd === data?.weeklyOff) return "WEEKLY_OFF";
    if (holidayMap.has(ds)) return "HOLIDAY";
    return null;
  };
  const cellOf = (s: StaffRow, d: number): (Cell & { auto?: boolean; dirty?: boolean }) | null => {
    const dk = dirty[key(s.id, d)];
    if (dk) return dk.status === "CLEAR" ? null : { ...dk, dirty: true };
    if (s.cells[d]) return s.cells[d];
    const a = autoStatus(d, s);
    return a ? { status: a, ot: 0, auto: true } : null;
  };
  const inService = (s: StaffRow, d: number) => {
    const ds = dateOf(d);
    return ds >= s.joiningDate && (!s.leavingDate || ds <= s.leavingDate);
  };
  const setCell = (s: StaffRow, d: number, status: string, ot = 0, remarks?: string) => {
    if (!canEdit || s.locked || !inService(s, d)) return;
    if (s.cells[d]?.leave && status !== s.cells[d].status && !confirm("This day is marked from an approved leave. Override it?")) return;
    setDirty((x) => ({ ...x, [key(s.id, d)]: { status, ot, remarks } }));
  };

  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    const entries = Object.entries(dirty).map(([k, v]) => {
      const [staffId, d] = k.split("|");
      return { staffId, date: dateOf(Number(d)), status: v.status, otHours: v.ot, remarks: v.remarks };
    });
    if (!entries.length) return toast("No changes to save", "err");
    setSaving(true);
    try {
      const r = await apiFetch<{ saved: number; cleared: number }>("/api/attendance", { body: { entries } });
      toast(`Saved ${r.saved} entries${r.cleared ? `, cleared ${r.cleared}` : ""}`);
      setDirty({});
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setSaving(false);
    }
  }

  function fillPresent() {
    if (!data) return;
    const next = { ...dirty };
    const days = tab === "daily" ? [Number(date.slice(8, 10))] : Array.from({ length: data.days }, (_, i) => i + 1);
    const today = new Date().toLocaleDateString("en-CA");
    for (const s of data.staff) {
      if (s.locked) continue;
      for (const d of days) {
        if (dateOf(d) > today && tab === "grid") continue;
        if (!inService(s, d) || s.cells[d] || next[key(s.id, d)] || autoStatus(d, s)) continue;
        next[key(s.id, d)] = { status: "PRESENT", ot: 0 };
      }
    }
    setDirty(next);
    toast("Unmarked working days set to Present. Review and Save.");
  }

  const dayNum = Number(date.slice(8, 10));
  const changed = Object.keys(dirty).length;

  return (
    <form onSubmit={save} data-hotkey-save className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-auto">Attendance</h1>
        <div className="flex rounded-lg border border-slate-300 p-0.5 dark:border-navy-600">
          {(["daily", "grid"] as const).map((t) => (
            <button type="button" key={t} onClick={() => setTab(t)} className={clsx("rounded-md px-3 py-1 text-sm", tab === t ? "bg-navy-800 text-white dark:bg-gold-500 dark:text-navy-950" : "")}>
              {t === "daily" ? "Daily marking" : "Monthly register"}
            </button>
          ))}
        </div>
      </div>
      <div className="card flex flex-wrap items-end gap-2 p-3">
        {tab === "daily" ? (
          <input type="date" className="input max-w-[170px]" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        ) : (
          <>
            <select className="input max-w-[130px]" value={month} onChange={(e) => setMonth(+e.target.value)}>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <input type="number" className="input max-w-[100px]" value={year} onChange={(e) => setYear(+e.target.value)} />
          </>
        )}
        <select className="input max-w-[200px]" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">All departments</option>
          {depts.data?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select className="input max-w-[180px]" value={grp} onChange={(e) => setGrp(e.target.value)}>
          <option value="">All groups</option>
          {masters.data?.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <select className="input max-w-[180px]" value={con} onChange={(e) => setCon(e.target.value)}>
          <option value="">All contractors</option>
          {masters.data?.contractors.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        {canEdit && (
          <>
            <button type="button" className="btn-outline" onClick={fillPresent}>
              Mark unmarked as Present
            </button>
            <button className="btn-primary" disabled={saving || !changed}>
              {saving ? "Saving..." : `Save${changed ? ` (${changed})` : ""} - Ctrl+S`}
            </button>
          </>
        )}
        <div className="ml-auto">
          <ExportButtons url={`/api/reports/attendance-summary?year=${gy}&month=${gm}&departmentId=${dept}`} />
        </div>
      </div>
      {tab === "grid" && canEdit && (
        <div className="no-print flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-semibold">Click cells to mark as:</span>
          {[...Object.entries(CODES), ["CLEAR", { code: "Clear", cls: "bg-white border dark:bg-navy-800", label: "Clear" }] as const].map(([k, c]) => (
            <button type="button" key={k} onClick={() => setBrush(k)} className={clsx("rounded px-2 py-1 font-semibold", c.cls, brush === k && "ring-2 ring-navy-700 dark:ring-gold-400")}>
              {c.code} {c.label !== c.code && <span className="font-normal">{c.label}</span>}
            </button>
          ))}
          <span className="ml-2 text-slate-500">Shift+click a cell to enter OT hours. Blank working day = Absent in salary.</span>
        </div>
      )}
      <ErrorBox text={error} />
      {loading && !data ? (
        <Spinner />
      ) : !data?.staff.length ? (
        <div className="card">
          <Empty text="No staff for this period." />
        </div>
      ) : tab === "daily" ? (
        <div className="card overflow-x-auto">
          <div className="border-b px-3 py-2 text-sm dark:border-navy-700">
            {new Date(date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            {holidayMap.get(date) && <span className="ml-2 font-semibold text-sky-700">Holiday: {holidayMap.get(date)}</span>}
            {autoStatus(dayNum) === "WEEKLY_OFF" && <span className="ml-2 font-semibold text-slate-500">Weekly off</span>}
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Staff</th>
                <th>Department</th>
                <th>Status</th>
                <th>OT hours</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {data.staff.map((s) => {
                const c = cellOf(s, dayNum);
                const disabled = !canEdit || s.locked || !inService(s, dayNum);
                return (
                  <tr key={s.id}>
                    <td>
                      <div className="font-medium">{s.name}</div>
                      <div className="font-mono text-xs text-slate-500">{s.staffCode}</div>
                    </td>
                    <td>
                      {s.department}
                      <div className="text-xs text-slate-500">{[s.group, s.contractor, s.shift].filter(Boolean).join(" | ")}</div>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(CODES).map(([k, v]) => (
                          <button
                            type="button"
                            key={k}
                            title={v.label}
                            disabled={disabled}
                            onClick={() => setCell(s, dayNum, k, c?.ot || 0, c?.remarks || undefined)}
                            className={clsx("rounded px-2 py-1 text-xs font-semibold disabled:opacity-40", c?.status === k ? v.cls + " ring-2 ring-navy-600 dark:ring-gold-400" : "border border-slate-200 dark:border-navy-700")}
                          >
                            {v.code}
                          </button>
                        ))}
                        {s.locked && <span className="text-xs text-slate-500">Salary generated</span>}
                        {!inService(s, dayNum) && <span className="text-xs text-slate-500">Not in service</span>}
                        {c?.auto && <span className="text-xs text-slate-500">(auto)</span>}
                      </div>
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        max={24}
                        step={0.5}
                        className="input w-20 py-1"
                        disabled={disabled}
                        value={c?.ot ?? 0}
                        onChange={(e) => setCell(s, dayNum, c?.status && !c.auto ? c.status : c?.status || "PRESENT", Number(e.target.value), c?.remarks || undefined)}
                      />
                    </td>
                    <td>
                      <input className="input py-1" disabled={disabled} value={c?.remarks ?? ""} onChange={(e) => setCell(s, dayNum, c?.status || "PRESENT", c?.ot || 0, e.target.value)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card print-area overflow-auto" style={{ maxHeight: "70vh" }}>
          <table className="text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-20 bg-navy-800 px-2 py-2 text-left text-white">Staff</th>
                {Array.from({ length: data.days }, (_, i) => i + 1).map((d) => {
                  const a = autoStatus(d);
                  return (
                    <th key={d} className={clsx("sticky top-0 min-w-[30px] px-0.5 py-1 text-center text-white", a ? "bg-navy-600" : "bg-navy-800")} title={holidayMap.get(dateOf(d))}>
                      {d}
                      <div className="text-[9px] font-normal">{["S", "M", "T", "W", "T", "F", "S"][new Date(dateOf(d) + "T00:00:00Z").getUTCDay()]}</div>
                    </th>
                  );
                })}
                <th className="sticky top-0 bg-navy-800 px-2 text-white">P</th>
                <th className="sticky top-0 bg-navy-800 px-2 text-white">A</th>
                <th className="sticky top-0 bg-navy-800 px-2 text-white">OT</th>
              </tr>
            </thead>
            <tbody>
              {data.staff.map((s) => {
                let p = 0, a = 0, ot = 0;
                return (
                  <tr key={s.id} className="border-b border-slate-100 dark:border-navy-800">
                    <td className="sticky left-0 z-10 bg-white px-2 py-1 whitespace-nowrap dark:bg-navy-900">
                      <div className="font-medium">{s.name}</div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {s.staffCode}
                        {s.locked && " - salary generated"}
                      </div>
                    </td>
                    {Array.from({ length: data.days }, (_, i) => i + 1).map((d) => {
                      const c = cellOf(s, d);
                      const ok = inService(s, d);
                      if (c?.status === "PRESENT") p++;
                      if (c?.status === "HALF_DAY") { p += 0.5; a += 0.5; }
                      if (c?.status === "ABSENT" || c?.status === "UNPAID_LEAVE" || (!c && ok)) a++;
                      ot += c?.ot || 0;
                      const info = c ? CODES[c.status] : null;
                      return (
                        <td key={d} className="p-0.5 text-center">
                          <button
                            type="button"
                            disabled={!canEdit || s.locked || !ok}
                            title={`${dateOf(d)}${c ? " - " + info?.label : ""}${c?.ot ? ` - OT ${c.ot}h` : ""}${c?.remarks ? " - " + c.remarks : ""}`}
                            onClick={(e) => {
                              if (e.shiftKey) {
                                const h = prompt("OT hours for " + dateOf(d), String(c?.ot || 0));
                                if (h !== null && !isNaN(Number(h))) setCell(s, d, c?.status || "PRESENT", Number(h), c?.remarks || undefined);
                              } else setCell(s, d, brush, brush === "PRESENT" || brush === "HALF_DAY" ? c?.ot || 0 : 0);
                            }}
                            className={clsx(
                              "h-7 w-full min-w-[26px] rounded text-[10px] font-bold",
                              !ok ? "bg-slate-100 text-slate-300 dark:bg-navy-950" : info ? info.cls : "border border-dashed border-slate-300 dark:border-navy-600",
                              c?.auto && "opacity-60",
                              c && "dirty" in c && c.dirty && "ring-2 ring-gold-500",
                            )}
                          >
                            {ok ? info?.code ?? "" : "-"}
                            {c?.ot ? <sup>+{c.ot}</sup> : null}
                          </button>
                        </td>
                      );
                    })}
                    <td className="px-2 text-center font-semibold">{p}</td>
                    <td className="px-2 text-center font-semibold text-red-600">{a}</td>
                    <td className="px-2 text-center">{ot}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </form>
  );
}

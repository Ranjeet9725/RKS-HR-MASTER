"use client";
import { useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { useApi, Spinner, Empty, apiFetch, toast, Field, Modal } from "@/components/ui";
import { usePerms } from "@/components/usePerms";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
type Shift = {
  id: string; name: string; startTime: string; endTime: string; workHours: string; weeklyOffs: number[]; otMultiplier: string; salaryDivisor: number;
  dailyPaidWeeklyOff: boolean; dailyPaidHolidays: boolean; isDefault: boolean; notes: string | null; _count: { staff: number; groups: number; contractors: number };
};
type Grp = { id: string; name: string; shiftId: string | null; shift: { name: string } | null; _count: { staff: number } };
type Con = Grp & { phone: string | null; address: string | null; active: boolean };
type Data = { groups: Grp[]; contractors: Con[]; shifts: Shift[] };

export default function ShiftsPage() {
  const { data, reload } = useApi<Data>("/api/masters");
  const perms = usePerms();
  const canEdit = perms.has("staff.edit");
  const [shift, setShift] = useState<Partial<Shift> | null>(null);
  const [grp, setGrp] = useState<{ kind: "group" | "contractor"; v: Partial<Con> } | null>(null);

  async function del(kind: string, id: string, name: string) {
    if (!confirm(`Delete ${kind} "${name}"? Staff linked to it stay, they just move to the next rule (group / contractor / default shift / company).`)) return;
    try {
      await apiFetch("/api/masters", { body: { action: "delete", kind, id } });
      toast("Deleted");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  if (!data) return <Spinner />;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Shifts, Groups &amp; Contractors</h1>
        <p className="text-sm text-slate-500">
          Every shift has its own timing, weekly off, work hours, OT rate and salary rules. Rules used for a staff member: own shift → group&apos;s shift → contractor&apos;s shift → default shift → company weekly off (Settings).
        </p>
      </div>

      <section className="space-y-2">
        <div className="flex items-center">
          <h2 className="mr-auto font-bold">Shifts / time-tables</h2>
          {canEdit && (
            <button className="btn-primary btn-sm" data-hotkey-new onClick={() => setShift({ name: "", startTime: "09:00", endTime: "18:00", workHours: "8", weeklyOffs: [0], otMultiplier: "1", salaryDivisor: 0, dailyPaidWeeklyOff: false, dailyPaidHolidays: false, isDefault: !data.shifts.length })}>
              <Plus size={14} /> New shift
            </button>
          )}
        </div>
        <div className="card overflow-x-auto">
          {!data.shifts.length ? (
            <Empty text="No shifts yet. Until you add one, company weekly off and 8 hours/day are used for everyone." />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th><th>Timing</th><th>Weekly off</th><th>Hours/day</th><th>OT rate</th><th>Per-day basis</th><th>Daily wage gets paid for</th><th>Used by</th><th></th>
                </tr>
              </thead>
              <tbody>
                {data.shifts.map((s) => (
                  <tr key={s.id}>
                    <td className="font-medium">{s.name} {s.isDefault && <span className="badge bg-gold-100 text-gold-800">Default</span>}</td>
                    <td>{s.startTime} - {s.endTime}</td>
                    <td>{s.weeklyOffs.length ? s.weeklyOffs.map((d) => DAYS[d]).join(", ") : "None"}</td>
                    <td>{Number(s.workHours)}</td>
                    <td>x{Number(s.otMultiplier)}</td>
                    <td>{s.salaryDivisor ? `${s.salaryDivisor} days` : "Days in month"}</td>
                    <td className="text-xs">{[s.dailyPaidWeeklyOff && "Weekly off", s.dailyPaidHolidays && "Holidays"].filter(Boolean).join(", ") || "Only worked days"}</td>
                    <td className="text-xs">{s._count.staff} staff, {s._count.groups} groups, {s._count.contractors} contractors</td>
                    <td className="whitespace-nowrap text-right">
                      {canEdit && (
                        <>
                          <button className="btn-outline btn-sm" onClick={() => setShift(s)}><Pencil size={12} /></button>{" "}
                          <button className="btn-outline btn-sm text-red-600" onClick={() => del("shift", s.id, s.name)}><Trash2 size={12} /></button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {(["group", "contractor"] as const).map((kind) => {
          const list: Con[] = kind === "group" ? (data.groups as Con[]) : data.contractors;
          return (
            <section key={kind} className="space-y-2">
              <div className="flex items-center">
                <h2 className="mr-auto font-bold">{kind === "group" ? "Groups" : "Contractors"}</h2>
                {canEdit && (
                  <button className="btn-outline btn-sm" onClick={() => setGrp({ kind, v: { name: "", shiftId: null, active: true } })}>
                    <Plus size={14} /> Add {kind}
                  </button>
                )}
              </div>
              <div className="card overflow-x-auto">
                {!list.length ? (
                  <Empty text={`No ${kind}s yet.`} />
                ) : (
                  <table className="table">
                    <thead>
                      <tr><th>Name</th>{kind === "contractor" && <th>Phone</th>}<th>Shift</th><th>Staff</th><th></th></tr>
                    </thead>
                    <tbody>
                      {list.map((g) => (
                        <tr key={g.id}>
                          <td className="font-medium">{g.name}{kind === "contractor" && !g.active && <span className="ml-1 text-xs text-red-600">(inactive)</span>}</td>
                          {kind === "contractor" && <td>{g.phone || "-"}</td>}
                          <td>{g.shift?.name || "-"}</td>
                          <td>{g._count.staff}</td>
                          <td className="whitespace-nowrap text-right">
                            {canEdit && (
                              <>
                                <button className="btn-outline btn-sm" onClick={() => setGrp({ kind, v: g })}><Pencil size={12} /></button>{" "}
                                <button className="btn-outline btn-sm text-red-600" onClick={() => del(kind, g.id, g.name)}><Trash2 size={12} /></button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <ShiftModal v={shift} setV={setShift} onDone={reload} />
      <GroupModal st={grp} setSt={setGrp} shifts={data.shifts} onDone={reload} />
    </div>
  );
}

function ShiftModal({ v, setV, onDone }: { v: Partial<Shift> | null; setV: (v: Partial<Shift> | null) => void; onDone: () => void }) {
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/masters", { body: { action: "save-shift", ...v, _count: undefined } });
      toast("Shift saved");
      setV(null);
      onDone();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  if (!v) return null;
  const set = (k: keyof Shift) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const offs = v.weeklyOffs || [];
  return (
    <Modal open onClose={() => setV(null)} title={v.id ? "Edit shift" : "New shift"} wide>
      <form onSubmit={save} data-hotkey-save className="space-y-3">
        <div className="grid gap-3 md:grid-cols-4">
          <Field label="Shift name" className="md:col-span-2"><input className="input" required value={v.name || ""} onChange={set("name")} placeholder="General / Night / Contract A" /></Field>
          <Field label="Start time"><input className="input" type="time" required value={v.startTime} onChange={set("startTime")} /></Field>
          <Field label="End time"><input className="input" type="time" required value={v.endTime} onChange={set("endTime")} /></Field>
          <Field label="Work hours per day"><input className="input" type="number" min={1} max={24} step="0.25" required value={v.workHours} onChange={set("workHours")} /></Field>
          <Field label="OT rate (x hourly)">
            <select className="input" value={String(Number(v.otMultiplier))} onChange={set("otMultiplier")}>
              <option value="1">Single (x1)</option>
              <option value="1.5">One and half (x1.5)</option>
              <option value="2">Double (x2)</option>
            </select>
          </Field>
          <Field label="Per-day salary basis (monthly staff)">
            <select className="input" value={String(v.salaryDivisor ?? 0)} onChange={(e) => setV({ ...v, salaryDivisor: Number(e.target.value) })}>
              <option value="0">Days in month (28-31)</option>
              <option value="26">26 days</option>
              <option value="30">30 days</option>
            </select>
          </Field>
        </div>
        <Field label="Weekly off days (none = no weekly off)">
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1 rounded border px-2 py-1 text-sm">
                <input type="checkbox" checked={offs.includes(i)} onChange={(e) => setV({ ...v, weeklyOffs: e.target.checked ? [...offs, i] : offs.filter((x) => x !== i) })} /> {d}
              </label>
            ))}
          </div>
        </Field>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!v.dailyPaidWeeklyOff} onChange={(e) => setV({ ...v, dailyPaidWeeklyOff: e.target.checked })} /> Daily-wage staff paid for weekly off</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!v.dailyPaidHolidays} onChange={(e) => setV({ ...v, dailyPaidHolidays: e.target.checked })} /> Daily-wage staff paid for holidays</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!v.isDefault} onChange={(e) => setV({ ...v, isDefault: e.target.checked })} /> Default shift (for staff with no shift)</label>
        </div>
        <Field label="Other conditions / notes"><input className="input" value={v.notes || ""} onChange={set("notes")} /></Field>
        <p className="text-xs text-slate-500">OT rate per hour = (staff&apos;s own OT rate, or basic per day / work hours) x OT rate. Monthly staff: per day = fixed salary / basis; unpaid days are cut at that rate.</p>
        <button className="btn-primary">Save shift</button>
      </form>
    </Modal>
  );
}

function GroupModal({ st, setSt, shifts, onDone }: { st: { kind: "group" | "contractor"; v: Partial<Con> } | null; setSt: (s: { kind: "group" | "contractor"; v: Partial<Con> } | null) => void; shifts: Shift[]; onDone: () => void }) {
  if (!st) return null;
  const { kind, v } = st;
  const upd = (p: Partial<Con>) => setSt({ kind, v: { ...v, ...p } });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      const b = kind === "group" ? { action: "save-group", id: v.id, name: v.name, shiftId: v.shiftId } : { action: "save-contractor", id: v.id, name: v.name, phone: v.phone, address: v.address, shiftId: v.shiftId, active: v.active !== false };
      await apiFetch("/api/masters", { body: b });
      toast("Saved");
      setSt(null);
      onDone();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  return (
    <Modal open onClose={() => setSt(null)} title={`${v.id ? "Edit" : "Add"} ${kind}`}>
      <form onSubmit={save} data-hotkey-save className="space-y-3">
        <Field label="Name"><input className="input" required value={v.name || ""} onChange={(e) => upd({ name: e.target.value })} /></Field>
        {kind === "contractor" && (
          <>
            <Field label="Phone"><input className="input" value={v.phone || ""} onChange={(e) => upd({ phone: e.target.value })} /></Field>
            <Field label="Address"><input className="input" value={v.address || ""} onChange={(e) => upd({ address: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.active !== false} onChange={(e) => upd({ active: e.target.checked })} /> Active</label>
          </>
        )}
        <Field label="Shift for its staff (if staff has no own shift)">
          <select className="input" value={v.shiftId || ""} onChange={(e) => upd({ shiftId: e.target.value || null })}>
            <option value="">-</option>
            {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <button className="btn-primary">Save</button>
      </form>
    </Modal>
  );
}

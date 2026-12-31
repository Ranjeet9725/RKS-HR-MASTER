"use client";
import { useState } from "react";
import { useApi, apiFetch, toast, Field } from "./ui";
import { StaffSelect } from "./StaffSelect";

type LType = { id: string; code: string; name: string; annualQuota: string; paid: boolean; active: boolean };
type Bal = { leaveTypeId: string; code: string; name: string; paid: boolean; allotted: number; used: number; pending: number; balance: number };
export function ApplyForm({ staffId: fixedStaff, endpoint = "/api/leave", onDone }: { staffId?: string; endpoint?: string; onDone: () => void }) {
  const types = useApi<LType[]>("/api/leave-types");
  const [v, setV] = useState({ staffId: fixedStaff || "", leaveTypeId: "", fromDate: "", toDate: "", halfDay: false, reason: "" });
  const year = Number((v.fromDate || new Date().toISOString()).slice(0, 4));
  const bal = useApi<Bal[]>(!fixedStaff && v.staffId ? `/api/leave/balances?staffId=${v.staffId}&year=${year}` : fixedStaff ? `/api/portal/leave-balance?year=${year}` : null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(endpoint, { body: { ...v, toDate: v.halfDay ? v.fromDate : v.toDate } });
      toast("Leave applied");
      onDone();
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} data-hotkey-save className="space-y-3">
      {!fixedStaff && (
        <Field label="Staff">
          <StaffSelect value={v.staffId} onChange={(id) => setV({ ...v, staffId: id })} />
        </Field>
      )}
      <Field label="Leave type">
        <select className="input" required value={v.leaveTypeId} onChange={(e) => setV({ ...v, leaveTypeId: e.target.value })}>
          <option value="">Select</option>
          {types.data
            ?.filter((t) => t.active)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.code}){t.paid ? "" : " - unpaid"}
              </option>
            ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <input type="date" className="input" required value={v.fromDate} onChange={(e) => setV({ ...v, fromDate: e.target.value, toDate: v.toDate || e.target.value })} />
        </Field>
        <Field label="To">
          <input type="date" className="input" required={!v.halfDay} disabled={v.halfDay} value={v.halfDay ? v.fromDate : v.toDate} onChange={(e) => setV({ ...v, toDate: e.target.value })} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.halfDay} onChange={(e) => setV({ ...v, halfDay: e.target.checked })} /> Half day
      </label>
      <Field label="Reason">
        <textarea className="input" rows={2} required value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
      </Field>
      {bal.data && (
        <div className="rounded-lg bg-slate-50 p-2 text-xs dark:bg-navy-800">
          <b>Balance {year}:</b> {bal.data.map((b) => `${b.code} ${b.balance - b.pending}${b.pending ? ` (pending ${b.pending})` : ""}`).join(" | ")}
        </div>
      )}
      <p className="text-xs text-slate-500">Weekly off and holidays inside the range are not counted.</p>
      <button className="btn-primary w-full" disabled={busy}>
        {busy ? "Submitting..." : "Submit"}
      </button>
    </form>
  );
}


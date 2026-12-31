"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useApi, Spinner, ErrorBox, Empty, Badge, apiFetch, toast, fmtMoney, fmtDate, Field, Modal, ExportButtons } from "@/components/ui";
import { StaffSelect } from "@/components/StaffSelect";
import { usePerms } from "@/components/usePerms";

type Row = { id: string; staffId: string; type: string; date: string; amount: string; installment: string; mode: string; remarks: string | null; staff: { name: string; staffCode: string } };

export default function AdvancesPage() {
  const perms = usePerms();
  const [staffId, setStaffId] = useState("");
  const { data, error, loading, reload } = useApi<{ rows: Row[]; outstanding: Record<string, { advance: number; loan: number }> }>(`/api/advances?staffId=${staffId}`);
  const [show, setShow] = useState(false);
  const year = new Date().getFullYear();
  async function del(r: Row) {
    if (!confirm(`Delete this ${r.type.toLowerCase()} of ${fmtMoney(r.amount)}?`)) return;
    try {
      await apiFetch("/api/advances", { body: { action: "delete", id: r.id } });
      toast("Deleted");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function changeInst(r: Row) {
    const v = prompt(`Monthly salary cut for ${r.staff.name}'s ${r.type.toLowerCase()} (Rs.). 0 = cut everything from next salary.`, String(Number(r.installment)));
    if (v === null) return;
    if (!(Number(v) >= 0)) return toast("Enter a number 0 or more", "err");
    try {
      await apiFetch("/api/advances", { body: { action: "installment", id: r.id, installment: Number(v) } });
      toast("Monthly cut updated");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-auto">Advance / Loan</h1>
        {perms.has("advance.edit") && (
          <button className="btn-primary" data-hotkey-new onClick={() => setShow(true)}>
            <Plus size={16} /> Give advance / loan
          </button>
        )}
      </div>
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <StaffSelect value={staffId} onChange={setStaffId} all placeholder="All staff" className="input max-w-sm" />
        <div className="ml-auto">
          <ExportButtons url={`/api/reports/advances?from=2000-01-01&to=${year}-12-31&staffId=${staffId}`} />
        </div>
      </div>
      <p className="text-sm text-slate-500">
        Recovery happens automatically from salary: advance with monthly recovery 0 is recovered in full, otherwise by the monthly amount. You can override it per salary in Payroll → Single salary.
      </p>
      <ErrorBox text={error} />
      <div className="card print-area overflow-x-auto">
        {loading && !data ? (
          <Spinner />
        ) : !data?.rows.length ? (
          <Empty text="No advances or loans." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Staff</th>
                <th>Type</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Monthly recovery</th>
                <th>Mode</th>
                <th>Remarks</th>
                <th className="text-right">Staff outstanding</th>
                <th className="no-print"></th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => {
                const o = data.outstanding[r.staffId];
                return (
                  <tr key={r.id}>
                    <td>{fmtDate(r.date)}</td>
                    <td>
                      <div className="font-medium">{r.staff.name}</div>
                      <div className="font-mono text-xs text-slate-500">{r.staff.staffCode}</div>
                    </td>
                    <td>
                      <Badge v={r.type} />
                    </td>
                    <td className="text-right">{fmtMoney(r.amount)}</td>
                    <td className="text-right">{Number(r.installment) ? fmtMoney(r.installment) : "Full"}</td>
                    <td>{r.mode}</td>
                    <td>{r.remarks}</td>
                    <td className="text-right font-semibold">{fmtMoney(r.type === "LOAN" ? o?.loan : o?.advance)}</td>
                    <td className="no-print text-right">
                      {perms.has("advance.edit") && (
                        <button className="btn-outline btn-sm mr-1" title="Change monthly cut" onClick={() => changeInst(r)}>
                          Monthly cut
                        </button>
                      )}
                      {perms.has("advance.edit") && (
                        <button className="btn-outline btn-sm text-red-600" onClick={() => del(r)}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <NewAdvance open={show} onClose={() => setShow(false)} onDone={reload} />
    </div>
  );
}

function NewAdvance({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ staffId: "", type: "ADVANCE", date: new Date().toLocaleDateString("en-CA"), amount: "", installment: "0", mode: "CASH", remarks: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch("/api/advances", { body: v });
      toast("Saved");
      onClose();
      onDone();
      setV({ ...v, amount: "", remarks: "" });
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Give advance / loan">
      <form onSubmit={submit} data-hotkey-save className="space-y-3">
        <Field label="Staff">
          <StaffSelect value={v.staffId} onChange={(id) => setV({ ...v, staffId: id })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <select className="input" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })}>
              <option value="ADVANCE">Advance</option>
              <option value="LOAN">Loan</option>
            </select>
          </Field>
          <Field label="Date">
            <input type="date" className="input" required value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />
          </Field>
          <Field label="Amount (₹)">
            <input type="number" min="1" step="0.01" className="input" required value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} />
          </Field>
          <Field label="Monthly recovery (0 = full)">
            <input type="number" min="0" step="0.01" className="input" value={v.installment} onChange={(e) => setV({ ...v, installment: e.target.value })} />
          </Field>
          <Field label="Mode">
            <select className="input" value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value })}>
              <option>CASH</option>
              <option>BANK</option>
              <option>UPI</option>
              <option>CHEQUE</option>
            </select>
          </Field>
          <Field label="Remarks">
            <input className="input" value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} />
          </Field>
        </div>
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "Saving..." : "Save"}
        </button>
      </form>
    </Modal>
  );
}

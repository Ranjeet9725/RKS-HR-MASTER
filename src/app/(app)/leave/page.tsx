"use client";
import { useState } from "react";
import clsx from "clsx";
import { FileText, Check, X, Plus } from "lucide-react";
import { useApi, Spinner, ErrorBox, Empty, Badge, apiFetch, toast, fmtDate, Field, Modal, ExportButtons } from "@/components/ui";
import { StaffSelect } from "@/components/StaffSelect";
import { ApplyForm } from "@/components/LeaveApplyForm";
import { usePerms } from "@/components/usePerms";

type LeaveRow = { id: string; fromDate: string; toDate: string; days: string; halfDay: boolean; reason: string; status: string; decisionNote: string | null; staff: { name: string; staffCode: string }; leaveType: { code: string; name: string; paid: boolean } };
type LType = { id: string; code: string; name: string; annualQuota: string; paid: boolean; active: boolean };
type Bal = { leaveTypeId: string; code: string; name: string; paid: boolean; allotted: number; used: number; pending: number; balance: number };

export default function LeavePage() {
  const perms = usePerms();
  const [tab, setTab] = useState<"apps" | "balance" | "types">("apps");
  const tabs = [["apps", "Applications"], ["balance", "Balances"], ...(perms.has("leave.settings") ? [["types", "Leave types"]] : [])] as [typeof tab, string][];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-auto">Leave Management</h1>
        <div className="flex rounded-lg border border-slate-300 p-0.5 dark:border-navy-600">
          {tabs.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={clsx("rounded-md px-3 py-1 text-sm", tab === k ? "bg-navy-800 text-white dark:bg-gold-500 dark:text-navy-950" : "")}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {tab === "apps" && <Applications canApprove={perms.has("leave.approve")} />}
      {tab === "balance" && <Balances canAllocate={perms.has("leave.settings")} />}
      {tab === "types" && <Types />}
    </div>
  );
}

function Applications({ canApprove }: { canApprove: boolean }) {
  const [status, setStatus] = useState("PENDING");
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, error, loading, reload } = useApi<LeaveRow[]>(`/api/leave?status=${status}&year=${year}`);
  const [apply, setApply] = useState(false);
  async function decide(id: string, decision: string) {
    const note = decision === "APPROVED" ? "" : prompt(decision === "REJECTED" ? "Reason for rejection" : "Reason for cancelling") ?? null;
    if (note === null) return;
    try {
      await apiFetch(`/api/leave/${id}`, { body: { decision, note } });
      toast(`Leave ${decision.toLowerCase()}`);
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  return (
    <>
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <select className="input max-w-[160px]" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <input type="number" className="input max-w-[100px]" value={year} onChange={(e) => setYear(+e.target.value)} />
        <button className="btn-primary" data-hotkey-new onClick={() => setApply(true)}>
          <Plus size={16} /> Apply leave (Ctrl+N)
        </button>
        <div className="ml-auto">
          <ExportButtons url={`/api/reports/leave?from=${year}-01-01&to=${year}-12-31&status=${status}`} />
        </div>
      </div>
      <ErrorBox text={error} />
      <div className="card print-area overflow-x-auto">
        {loading && !data ? (
          <Spinner />
        ) : !data?.length ? (
          <Empty text="No leave applications." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Staff</th>
                <th>Type</th>
                <th>From</th>
                <th>To</th>
                <th className="text-right">Days</th>
                <th>Reason</th>
                <th>Status</th>
                <th className="no-print"></th>
              </tr>
            </thead>
            <tbody>
              {data.map((l) => (
                <tr key={l.id}>
                  <td>
                    <div className="font-medium">{l.staff.name}</div>
                    <div className="font-mono text-xs text-slate-500">{l.staff.staffCode}</div>
                  </td>
                  <td>
                    {l.leaveType.name}
                    {!l.leaveType.paid && <span className="text-xs text-red-600"> (unpaid)</span>}
                  </td>
                  <td>{fmtDate(l.fromDate)}</td>
                  <td>{fmtDate(l.toDate)}</td>
                  <td className="text-right">
                    {Number(l.days)}
                    {l.halfDay && " (half)"}
                  </td>
                  <td className="max-w-xs">
                    {l.reason}
                    {l.decisionNote && <div className="text-xs text-slate-500">Note: {l.decisionNote}</div>}
                  </td>
                  <td>
                    <Badge v={l.status} />
                  </td>
                  <td className="no-print whitespace-nowrap text-right">
                    <a className="btn-outline btn-sm" href={`/api/leave/${l.id}`} target="_blank" rel="noreferrer" title="Leave form PDF">
                      <FileText size={12} /> PDF
                    </a>{" "}
                    {canApprove && l.status === "PENDING" && (
                      <>
                        <button className="btn-sm btn bg-emerald-600 text-white" onClick={() => decide(l.id, "APPROVED")}>
                          <Check size={12} /> Approve
                        </button>{" "}
                        <button className="btn-danger btn-sm" onClick={() => decide(l.id, "REJECTED")}>
                          <X size={12} /> Reject
                        </button>
                      </>
                    )}
                    {canApprove && l.status === "APPROVED" && (
                      <button className="btn-outline btn-sm" onClick={() => decide(l.id, "CANCELLED")}>
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <ApplyModal open={apply} onClose={() => setApply(false)} onDone={reload} />
    </>
  );
}

function ApplyModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Apply leave for staff">
      {open && (
        <ApplyForm
          onDone={() => {
            onClose();
            onDone();
          }}
        />
      )}
    </Modal>
  );
}

function Balances({ canAllocate }: { canAllocate: boolean }) {
  const [staffId, setStaffId] = useState("");
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, error, reload } = useApi<Bal[]>(staffId ? `/api/leave/balances?staffId=${staffId}&year=${year}` : null);
  async function allocate(b: Bal) {
    const d = prompt(`Allotted ${b.name} days for ${year}`, String(b.allotted));
    if (d === null) return;
    try {
      await apiFetch("/api/leave-types", { body: { action: "allocate", staffId, leaveTypeId: b.leaveTypeId, year, days: d } });
      toast("Allotment updated");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  return (
    <>
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <StaffSelect value={staffId} onChange={setStaffId} className="input max-w-sm" />
        <input type="number" className="input max-w-[100px]" value={year} onChange={(e) => setYear(+e.target.value)} />
        <div className="ml-auto">
          <ExportButtons url={`/api/reports/leave-balance?year=${year}&staffId=${staffId}`} />
        </div>
      </div>
      <ErrorBox text={error} />
      <div className="card overflow-x-auto">
        {!staffId ? (
          <Empty text="Select a staff to see leave balance. Use Export for all staff." />
        ) : !data ? (
          <Spinner />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Leave type</th>
                <th className="text-right">Allotted</th>
                <th className="text-right">Used</th>
                <th className="text-right">Pending</th>
                <th className="text-right">Balance</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.map((b) => (
                <tr key={b.leaveTypeId}>
                  <td>
                    {b.name} ({b.code}) {!b.paid && <span className="text-xs text-red-600">unpaid</span>}
                  </td>
                  <td className="text-right">{b.allotted}</td>
                  <td className="text-right">{b.used}</td>
                  <td className="text-right">{b.pending}</td>
                  <td className="text-right font-bold">{b.balance}</td>
                  <td className="text-right">
                    {canAllocate && (
                      <button className="btn-outline btn-sm" onClick={() => allocate(b)}>
                        Change allotment
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function Types() {
  const { data, reload } = useApi<LType[]>("/api/leave-types");
  const [edit, setEdit] = useState<Partial<LType> | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/leave-types", { body: { ...edit, paid: !!edit?.paid, active: edit?.active !== false } });
      toast("Saved");
      setEdit(null);
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  return (
    <div className="card overflow-x-auto">
      <div className="flex justify-end p-3">
        <button className="btn-primary" onClick={() => setEdit({ paid: true, active: true, annualQuota: "0" })}>
          <Plus size={16} /> New leave type
        </button>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Name</th>
            <th className="text-right">Days / year</th>
            <th>Paid</th>
            <th>Active</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {data?.map((t) => (
            <tr key={t.id}>
              <td className="font-mono">{t.code}</td>
              <td>{t.name}</td>
              <td className="text-right">{Number(t.annualQuota)}</td>
              <td>{t.paid ? "Yes" : "No"}</td>
              <td>{t.active ? "Yes" : "No"}</td>
              <td className="text-right">
                <button className="btn-outline btn-sm" onClick={() => setEdit(t)}>
                  Edit
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit leave type" : "New leave type"}>
        {edit && (
          <form onSubmit={save} data-hotkey-save className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Code">
                <input className="input" required maxLength={8} value={edit.code || ""} onChange={(e) => setEdit({ ...edit, code: e.target.value })} />
              </Field>
              <Field label="Name" className="col-span-2">
                <input className="input" required value={edit.name || ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              </Field>
            </div>
            <Field label="Days per year">
              <input type="number" min={0} step={0.5} className="input" value={String(edit.annualQuota ?? 0)} onChange={(e) => setEdit({ ...edit, annualQuota: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!edit.paid} onChange={(e) => setEdit({ ...edit, paid: e.target.checked })} /> Paid leave (salary not deducted)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active
            </label>
            <button className="btn-primary w-full">Save</button>
          </form>
        )}
      </Modal>
    </div>
  );
}

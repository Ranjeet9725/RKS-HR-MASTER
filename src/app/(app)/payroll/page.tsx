"use client";
import { Fragment, useState } from "react";
import { FileText, Trash2, IndianRupee, Plus, Calculator, ChevronDown, ChevronRight } from "lucide-react";
import { useApi, Spinner, ErrorBox, Empty, Badge, apiFetch, toast, fmtMoney, fmtDate, Field, Modal, ExportButtons, MONTHS } from "@/components/ui";
import { StaffSelect } from "@/components/StaffSelect";
import { usePerms } from "@/components/usePerms";
import { Formula } from "@/components/Formula";

type Payment = { id: string; date: string; amount: string; mode: string; reference: string | null };
type Slip = Record<string, string | number> & {
  id: string; status: string; salaryType: string; staff: { id: string; name: string; staffCode: string; department: { name: string } | null }; payments: Payment[];
};
type Data = { slips: Slip[]; pending: { id: string; name: string; staffCode: string }[]; totals: Record<string, number> };

export default function PayrollPage() {
  const perms = usePerms();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [status, setStatus] = useState("");
  const { data, error, loading, reload } = useApi<Data>(`/api/payroll?year=${year}&month=${month}&status=${status}`);
  const [open, setOpen] = useState<string | null>(null);
  const [paySlip, setPaySlip] = useState<Slip | null>(null);
  const [single, setSingle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<{ created: { name: string; net: number }[]; skipped: { name: string; reason: string }[] } | null>(null);

  async function bulk() {
    if (!data?.pending.length) return;
    if (!confirm(`Generate salary for ${data.pending.length} staff for ${MONTHS[month - 1]} ${year}? Attendance for this month will be locked.`)) return;
    setBusy(true);
    try {
      const r = await apiFetch<NonNullable<typeof bulkResult>>("/api/payroll", { body: { action: "bulk", year, month } });
      setBulkResult(r);
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  async function del(s: Slip) {
    if (!confirm(`Delete salary of ${s.staff.name}? Attendance will be unlocked and you can generate again.`)) return;
    try {
      await apiFetch(`/api/payroll/${s.id}`, { method: "DELETE" });
      toast("Salary deleted");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  const T = data?.totals;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-auto">Payroll</h1>
        {perms.has("payroll.generate") && (
          <>
            <button className="btn-outline" data-hotkey-new onClick={() => setSingle(true)}>
              <Calculator size={16} /> Single salary / preview
            </button>
            <button className="btn-primary" disabled={busy || !data?.pending.length} onClick={bulk}>
              <Plus size={16} /> {busy ? "Generating..." : `Generate for all pending (${data?.pending.length ?? 0})`}
            </button>
          </>
        )}
      </div>
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <select className="input max-w-[130px]" value={month} onChange={(e) => setMonth(+e.target.value)}>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </select>
        <input type="number" className="input max-w-[100px]" value={year} onChange={(e) => setYear(+e.target.value)} />
        <select className="input max-w-[150px]" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All status</option>
          <option value="UNPAID">Unpaid</option>
          <option value="PARTIAL">Partial</option>
          <option value="PAID">Paid</option>
        </select>
        {!!data?.slips.length && (
          <a className="btn-outline btn-sm" href={`/api/payroll/slip?year=${year}&month=${month}`} target="_blank" rel="noreferrer">
            <FileText size={14} /> All slips PDF
          </a>
        )}
        <div className="ml-auto">
          <ExportButtons url={`/api/reports/payroll?year=${year}&month=${month}&status=${status}`} />
        </div>
      </div>
      {T && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Slips", String(T.count)],
            ["Gross", fmtMoney(T.gross)],
            ["Deductions", fmtMoney(T.deductions)],
            ["Net salary", fmtMoney(T.net)],
            ["Paid", fmtMoney(T.paid)],
            ["Due", fmtMoney(T.due)],
          ].map(([k, v]) => (
            <div key={k} className="card p-3">
              <div className="label">{k}</div>
              <div className="font-bold text-navy-800 dark:text-white">{v}</div>
            </div>
          ))}
        </div>
      )}
      {data && data.pending.length > 0 && (
        <div className="rounded-lg border border-gold-400 bg-gold-100/60 p-3 text-sm dark:bg-navy-800">
          <b>Not generated yet ({data.pending.length}):</b> {data.pending.map((p) => p.name).join(", ")}
        </div>
      )}
      <ErrorBox text={error} />
      <div className="card print-area overflow-x-auto">
        {loading && !data ? (
          <Spinner />
        ) : !data?.slips.length ? (
          <Empty text={`No salary generated for ${MONTHS[month - 1]} ${year}. Fill attendance first, then click Generate.`} />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th></th>
                <th>Staff</th>
                <th className="text-right">Pay days</th>
                <th className="text-right">OT hrs</th>
                <th className="text-right">Gross</th>
                <th className="text-right">Deductions</th>
                <th className="text-right">Net</th>
                <th className="text-right">Paid</th>
                <th>Status</th>
                <th className="no-print"></th>
              </tr>
            </thead>
            <tbody>
              {data.slips.map((s) => (
                <Fragment key={s.id}>
                  <tr>
                    <td>
                      <button className="no-print" onClick={() => setOpen(open === s.id ? null : s.id)} title="Show calculation">
                        {open === s.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </button>
                    </td>
                    <td>
                      <div className="font-medium">{s.staff.name}</div>
                      <div className="font-mono text-xs text-slate-500">
                        {s.staff.staffCode} {s.salaryType === "DAILY" && "- daily"}
                      </div>
                    </td>
                    <td className="text-right">
                      {Number(s.payableDays)}/{s.daysInMonth}
                    </td>
                    <td className="text-right">{Number(s.otHours)}</td>
                    <td className="text-right">{fmtMoney(s.grossEarnings)}</td>
                    <td className="text-right text-red-600">{fmtMoney(s.totalDeductions)}</td>
                    <td className="text-right font-bold">{fmtMoney(s.netSalary)}</td>
                    <td className="text-right">{fmtMoney(s.paidAmount)}</td>
                    <td>
                      <Badge v={s.status} />
                    </td>
                    <td className="no-print whitespace-nowrap text-right">
                      <a className="btn-outline btn-sm" href={`/api/payroll/slip?ids=${s.id}`} target="_blank" rel="noreferrer">
                        <FileText size={12} /> Slip
                      </a>{" "}
                      {perms.has("payroll.pay") && s.status !== "PAID" && (
                        <button className="btn-gold btn-sm" onClick={() => setPaySlip(s)}>
                          <IndianRupee size={12} /> Pay
                        </button>
                      )}{" "}
                      {perms.has("payroll.generate") && !s.payments.length && (
                        <button className="btn-outline btn-sm text-red-600" onClick={() => del(s)} title="Delete salary">
                          <Trash2 size={12} />
                        </button>
                      )}
                    </td>
                  </tr>
                  {open === s.id && (
                    <tr>
                      <td colSpan={10} className="bg-slate-50 dark:bg-navy-950">
                        <div className="grid gap-4 p-2 md:grid-cols-3">
                          <div className="text-xs">
                            <div className="mb-1 font-bold">Attendance</div>
                            Present {Number(s.presentDays)} | Half {s.halfDays} | W.Off {s.weeklyOffs} | Holiday {s.holidays} | Paid leave {Number(s.paidLeaveDays)} | Unpaid leave {Number(s.unpaidLeaveDays)} | Absent {Number(s.absentDays)}
                            <div className="mt-2 mb-1 font-bold">Payments</div>
                            {s.payments.length ? s.payments.map((p) => <div key={p.id}>{fmtDate(p.date)} - {p.mode} - {fmtMoney(p.amount)} {p.reference && `(${p.reference})`}</div>) : "None"}
                          </div>
                          <div className="md:col-span-2">
                            <div className="mb-1 text-xs font-bold">How it is calculated</div>
                            <Formula s={s} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <PayModal slip={paySlip} onClose={() => setPaySlip(null)} onDone={reload} />
      <SingleModal open={single} onClose={() => setSingle(false)} onDone={reload} year={year} month={month} />
      <Modal open={!!bulkResult} onClose={() => setBulkResult(null)} title="Salary generation result">
        {bulkResult && (
          <div className="space-y-2 text-sm">
            <p className="text-emerald-700">Created: {bulkResult.created.length}</p>
            {bulkResult.created.map((c) => (
              <div key={c.name}>
                {c.name} - {fmtMoney(c.net)}
              </div>
            ))}
            {bulkResult.skipped.length > 0 && <p className="mt-2 text-red-600">Skipped: {bulkResult.skipped.length}</p>}
            {bulkResult.skipped.map((c) => (
              <div key={c.name} className="text-red-600">
                {c.name}: {c.reason}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}

function PayModal({ slip, onClose, onDone }: { slip: Slip | null; onClose: () => void; onDone: () => void }) {
  const due = slip ? Math.round((Number(slip.netSalary) - Number(slip.paidAmount)) * 100) / 100 : 0;
  const [v, setV] = useState({ amount: "", date: new Date().toLocaleDateString("en-CA"), mode: "CASH", reference: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!slip) return;
    setBusy(true);
    try {
      await apiFetch(`/api/payroll/${slip.id}`, { body: { ...v, amount: Number(v.amount || due) } });
      toast("Payment recorded");
      onClose();
      onDone();
      setV({ ...v, amount: "", reference: "" });
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={!!slip} onClose={onClose} title={`Pay salary - ${slip?.staff.name ?? ""}`}>
      <form onSubmit={submit} data-hotkey-save className="space-y-3">
        <p className="text-sm">
          Net {fmtMoney(slip?.netSalary)} | Paid {fmtMoney(slip?.paidAmount)} | <b>Due {fmtMoney(due)}</b>
        </p>
        <Field label="Amount (blank = full due)">
          <input type="number" step="0.01" min="0.01" max={due} className="input" placeholder={String(due)} value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <input type="date" className="input" required value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />
          </Field>
          <Field label="Mode">
            <select className="input" value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value })}>
              <option>CASH</option>
              <option>BANK</option>
              <option>UPI</option>
              <option>CHEQUE</option>
            </select>
          </Field>
        </div>
        <Field label="Reference (UTR / cheque no.)">
          <input className="input" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} />
        </Field>
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "Saving..." : "Record payment"}
        </button>
      </form>
    </Modal>
  );
}

function SingleModal({ open, onClose, onDone, year, month }: { open: boolean; onClose: () => void; onDone: () => void; year: number; month: number }) {
  const [v, setV] = useState({ staffId: "", bonus: "", otherDeduction: "", lateDeduction: "", lateNote: "", advanceDeductionOverride: "", loanDeductionOverride: "", remarks: "" });
  const [prev, setPrev] = useState<{ staff: { name: string }; result: Record<string, number>; alreadyGenerated: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const payload = (action: string) => ({
    action, year, month, staffId: v.staffId, bonus: v.bonus === "" ? undefined : Number(v.bonus), otherDeduction: v.otherDeduction === "" ? undefined : Number(v.otherDeduction),
    lateDeduction: v.lateDeduction === "" ? undefined : Number(v.lateDeduction), lateNote: v.lateNote || undefined,
    advanceDeductionOverride: v.advanceDeductionOverride === "" ? null : Number(v.advanceDeductionOverride),
    loanDeductionOverride: v.loanDeductionOverride === "" ? null : Number(v.loanDeductionOverride), remarks: v.remarks || undefined,
  });
  async function preview() {
    if (!v.staffId) return toast("Select staff", "err");
    try {
      setPrev(await apiFetch("/api/payroll", { body: payload("preview") }));
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function generate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch("/api/payroll", { body: payload("single") });
      toast("Salary generated");
      setPrev(null);
      onClose();
      onDone();
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setV({ ...v, [k]: e.target.value });
    setPrev(null);
  };
  return (
    <Modal open={open} onClose={onClose} title={`Salary for ${MONTHS[month - 1]} ${year}`} wide>
      <form onSubmit={generate} data-hotkey-save className="space-y-3">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Staff" className="md:col-span-3">
            <StaffSelect value={v.staffId} all onChange={(id) => { setV({ ...v, staffId: id }); setPrev(null); }} />
          </Field>
          <Field label="Addition / Bonus (₹)">
            <input type="number" min={0} step="0.01" className="input" value={v.bonus} onChange={set("bonus")} />
          </Field>
          <Field label="Other deduction (₹)">
            <input type="number" min={0} step="0.01" className="input" value={v.otherDeduction} onChange={set("otherDeduction")} />
          </Field>
          <Field label="Remarks">
            <input className="input" value={v.remarks} onChange={set("remarks")} />
          </Field>
          <Field label="Late in / early out cut (₹)">
            <input type="number" min={0} step="0.01" className="input" value={v.lateDeduction} onChange={set("lateDeduction")} />
          </Field>
          <Field label="Late / early note (e.g. 3 days, 2h 15m)">
            <input className="input" value={v.lateNote} onChange={set("lateNote")} />
          </Field>
          <Field label="Advance recovery (blank = auto)">
            <input type="number" min={0} step="0.01" className="input" value={v.advanceDeductionOverride} onChange={set("advanceDeductionOverride")} />
          </Field>
          <Field label="Loan recovery (blank = auto)">
            <input type="number" min={0} step="0.01" className="input" value={v.loanDeductionOverride} onChange={set("loanDeductionOverride")} />
          </Field>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-outline" onClick={preview}>
            <Calculator size={16} /> Preview calculation
          </button>
          <button className="btn-primary" disabled={busy || !prev || prev.alreadyGenerated}>
            Generate salary
          </button>
        </div>
        {prev && (
          <div className="rounded-lg border border-gold-400 p-3">
            {prev.alreadyGenerated && <p className="mb-2 font-semibold text-red-600">Salary for this month is already generated. Delete it first to regenerate.</p>}
            <div className="mb-2 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
              <div>Payable days: <b>{prev.result.payableDays}/{prev.result.daysInMonth}</b></div>
              <div>Gross: <b>{fmtMoney(prev.result.grossEarnings)}</b></div>
              <div>Deductions: <b className="text-red-600">{fmtMoney(prev.result.totalDeductions)}</b></div>
              <div>Net: <b className="text-emerald-700">{fmtMoney(prev.result.netSalary)}</b></div>
            </div>
            <Formula s={{ ...prev.result, salaryType: (prev.staff as { salaryType?: string }).salaryType }} />
          </div>
        )}
      </form>
    </Modal>
  );
}

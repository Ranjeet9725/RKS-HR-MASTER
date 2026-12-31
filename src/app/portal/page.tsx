"use client";
import { useState } from "react";
import Link from "next/link";
import { LogOut, KeyRound, FileText, Plus } from "lucide-react";
import { useApi, Spinner, ErrorBox, Empty, Badge, Modal, Toaster, apiFetch, toast, fmtMoney, fmtDate, MONTHS } from "@/components/ui";
import { BrandMark } from "@/components/Brand";
import { ApplyForm } from "@/components/LeaveApplyForm";
import { ChatView } from "@/components/ChatView";

type Portal = {
  profile: { name: string; staffCode: string; designation: string | null; department: string | null; group: string | null; contractor: string | null; phone: string | null; joiningDate: string; aadhaar: string; bank: string | null; shift: string };
  year: number; month: number;
  attendance: { date: string; status: string; ot: number }[];
  payslips: { id: string; year: number; month: number; payableDays: string; grossEarnings: string; totalDeductions: string; netSalary: string; paidAmount: string; status: string }[];
  leaves: { id: string; fromDate: string; toDate: string; days: string; status: string; reason: string; leaveType: { name: string } }[];
  balances: { leaveTypeId: string; name: string; allotted: number; used: number; pending: number; balance: number }[];
  letters: { id: string; refNo: string; title: string; date: string }[];
  balance: number;
  outstanding: { advance: number; loan: number };
};
const CODE: Record<string, string> = { PRESENT: "P", ABSENT: "A", HALF_DAY: "H", WEEKLY_OFF: "WO", HOLIDAY: "HO", PAID_LEAVE: "PL", UNPAID_LEAVE: "UL" };

export default function PortalPage() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const { data, error, loading, reload } = useApi<Portal>(`/api/portal?year=${ym.y}&month=${ym.m}`);
  const me = useApi<{ company: { name: string; logo: string | null } | null }>("/api/auth/me");
  const [apply, setApply] = useState(false);
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }
  async function cancel(id: string) {
    if (!confirm("Cancel this leave request?")) return;
    try {
      await apiFetch("/api/portal", { body: { action: "cancel", id } });
      toast("Leave cancelled");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  const p = data?.profile;
  const count = (st: string) => data?.attendance.filter((a) => a.status === st).length ?? 0;
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-navy-950">
      <Toaster />
      <header className="flex items-center gap-3 bg-navy-900 px-4 py-3 text-white">
        <BrandMark size={34} logo={me.data?.company?.logo} />
        <div className="mr-auto">
          <div className="font-bold">{me.data?.company?.name ?? "RKS HR MASTER"}</div>
          <div className="text-xs text-gold-300">My HR - staff self service</div>
        </div>
        <Link href="/account" className="btn-outline btn-sm !bg-transparent !text-white"><KeyRound size={14} /> Password</Link>
        <button onClick={logout} className="btn-gold btn-sm"><LogOut size={14} /> Logout</button>
      </header>
      <main className="mx-auto max-w-5xl space-y-4 p-4">
        <ErrorBox text={error} />
        {loading && !data ? <Spinner /> : p && data && (
          <>
            <div className="card grid gap-2 p-4 sm:grid-cols-3">
              <div className="sm:col-span-3"><div className="text-xl font-bold">{p.name}</div><div className="font-mono text-sm text-slate-500">{p.staffCode}</div></div>
              {[["Designation", p.designation], ["Department", p.department], ["Group / Contractor", [p.group, p.contractor].filter(Boolean).join(" / ")], ["Joining", fmtDate(p.joiningDate)], ["Mobile", p.phone], ["Aadhaar", p.aadhaar], ["Bank", p.bank], ["Shift / rules", p.shift]].map(([k, v]) => (
                <div key={k as string} className="text-sm"><span className="text-slate-500">{k}: </span><b>{v || "-"}</b></div>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="card p-4"><div className="text-xs text-slate-500">Salary balance</div><div className="text-2xl font-bold">{fmtMoney(Math.abs(data.balance))}</div><div className="text-xs">{data.balance >= 0 ? "payable to you" : "you owe the company"}</div></div>
              <div className="card p-4"><div className="text-xs text-slate-500">Advance outstanding</div><div className="text-2xl font-bold">{fmtMoney(data.outstanding.advance)}</div></div>
              <div className="card p-4"><div className="text-xs text-slate-500">Loan outstanding</div><div className="text-2xl font-bold">{fmtMoney(data.outstanding.loan)}</div></div>
            </div>

            <section className="card p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 className="mr-auto font-bold">My attendance</h2>
                <select className="input w-28" value={ym.m} onChange={(e) => setYm({ ...ym, m: Number(e.target.value) })}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
                <input type="number" className="input w-24" value={ym.y} onChange={(e) => setYm({ ...ym, y: Number(e.target.value) })} />
              </div>
              <div className="mb-2 text-sm">Present {count("PRESENT")} · Half day {count("HALF_DAY")} · Absent {count("ABSENT")} · Paid leave {count("PAID_LEAVE")} · OT {data.attendance.reduce((s, a) => s + a.ot, 0)} h</div>
              {!data.attendance.length ? <Empty text="No attendance marked for this month yet." /> : (
                <div className="flex flex-wrap gap-1">
                  {data.attendance.map((a) => (
                    <div key={a.date} className="w-12 rounded border p-1 text-center text-xs dark:border-navy-700" title={a.status}>
                      <div className="text-slate-500">{new Date(a.date).getUTCDate()}</div>
                      <b>{CODE[a.status] ?? a.status}</b>{a.ot ? <div className="text-[10px]">+{a.ot}h</div> : null}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card overflow-x-auto p-4">
              <h2 className="mb-2 font-bold">My salary slips</h2>
              {!data.payslips.length ? <Empty text="No salary slips yet." /> : (
                <table className="table">
                  <thead><tr><th>Month</th><th className="text-right">Days</th><th className="text-right">Gross</th><th className="text-right">Deductions</th><th className="text-right">Net</th><th className="text-right">Paid</th><th>Status</th><th></th></tr></thead>
                  <tbody>
                    {data.payslips.map((s) => (
                      <tr key={s.id}>
                        <td>{MONTHS[s.month - 1]} {s.year}</td><td className="text-right">{Number(s.payableDays)}</td><td className="text-right">{fmtMoney(s.grossEarnings)}</td><td className="text-right">{fmtMoney(s.totalDeductions)}</td>
                        <td className="text-right font-semibold">{fmtMoney(s.netSalary)}</td><td className="text-right">{fmtMoney(s.paidAmount)}</td><td><Badge v={s.status} /></td>
                        <td><a className="btn-outline btn-sm" href={`/api/payroll/slip?ids=${s.id}`} target="_blank" rel="noreferrer"><FileText size={12} /> Slip PDF</a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="card overflow-x-auto p-4">
              <div className="mb-2 flex items-center">
                <h2 className="mr-auto font-bold">My leave</h2>
                <button className="btn-primary btn-sm" onClick={() => setApply(true)}><Plus size={14} /> Apply leave</button>
              </div>
              <div className="mb-3 flex flex-wrap gap-2">
                {data.balances.map((b) => <div key={b.leaveTypeId} className="rounded border px-3 py-1 text-sm dark:border-navy-700">{b.name}: <b>{b.balance}</b> left <span className="text-xs text-slate-500">({b.used} used{b.pending ? `, ${b.pending} pending` : ""})</span></div>)}
              </div>
              {!data.leaves.length ? <Empty text="No leave applications." /> : (
                <table className="table">
                  <thead><tr><th>Type</th><th>From</th><th>To</th><th className="text-right">Days</th><th>Reason</th><th>Status</th><th></th></tr></thead>
                  <tbody>
                    {data.leaves.map((l) => (
                      <tr key={l.id}>
                        <td>{l.leaveType.name}</td><td>{fmtDate(l.fromDate)}</td><td>{fmtDate(l.toDate)}</td><td className="text-right">{Number(l.days)}</td><td>{l.reason}</td><td><Badge v={l.status} /></td>
                        <td className="whitespace-nowrap">
                          <a className="btn-outline btn-sm" href={`/api/leave/${l.id}`} target="_blank" rel="noreferrer">Form</a>{" "}
                          {l.status === "PENDING" && <button className="btn-outline btn-sm text-red-600" onClick={() => cancel(l.id)}>Cancel</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="space-y-2">
              <h2 className="font-bold">Chat with HR (salary, kharchi, leave, other)</h2>
              <ChatView side="staff" />
            </section>

            <section className="card p-4">
              <h2 className="mb-2 font-bold">My letters</h2>
              {!data.letters.length ? <Empty text="No letters issued to you." /> : (
                <ul className="space-y-1 text-sm">
                  {data.letters.map((l) => (
                    <li key={l.id}><a className="underline" href={`/api/letters/${l.id}`} target="_blank" rel="noreferrer">{l.title}</a> <span className="text-slate-500">· {l.refNo} · {fmtDate(l.date)}</span></li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
      <Modal open={apply} onClose={() => setApply(false)} title="Apply leave">
        <ApplyForm staffId="me" endpoint="/api/portal" onDone={() => { setApply(false); reload(); }} />
      </Modal>
    </div>
  );
}

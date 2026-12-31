"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useApi, Spinner, ErrorBox, Empty, fmtMoney, fmtDate, ExportButtons } from "@/components/ui";
import { StaffSelect } from "@/components/StaffSelect";

type T = { title: string; subtitle?: string; rows: { date: string; type: string; narration: string; debit: number | null; credit: number | null; balance: number; side: string }[]; totals?: Record<string, number> };

function Ledger() {
  const sp = useSearchParams();
  const [staffId, setStaffId] = useState(sp.get("staffId") || "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const qs = new URLSearchParams({ staffId, from, to }).toString();
  const { data, error, loading } = useApi<T>(staffId ? `/api/reports/ledger?${qs}` : null);
  return (
    <div className="space-y-4">
      <h1 className="page-title">Staff Ledger</h1>
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <StaffSelect value={staffId} onChange={setStaffId} all className="input max-w-sm" />
        <input type="date" className="input max-w-[160px]" value={from} onChange={(e) => setFrom(e.target.value)} title="From" />
        <input type="date" className="input max-w-[160px]" value={to} onChange={(e) => setTo(e.target.value)} title="To" />
        {staffId && (
          <div className="ml-auto">
            <ExportButtons url={`/api/reports/ledger?${qs}`} />
          </div>
        )}
      </div>
      <p className="text-sm text-slate-500">Earned (Cr) = salary earned after leave/other deductions. Paid/Given (Dr) = salary payments, advances and loans. Positive balance = payable to staff; negative = recoverable from staff.</p>
      <ErrorBox text={error} />
      <div className="card print-area overflow-x-auto">
        {!staffId ? (
          <Empty text="Select a staff to see the ledger." />
        ) : loading || !data ? (
          <Spinner />
        ) : (
          <>
            <div className="border-b px-3 py-2 text-sm dark:border-navy-700">
              <b>{data.title}</b> <span className="text-slate-500">{data.subtitle}</span>
            </div>
            {data.rows.length === 0 ? (
              <Empty text="No entries." />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Particulars</th>
                    <th className="text-right">Earned (Cr)</th>
                    <th className="text-right">Paid / Given (Dr)</th>
                    <th className="text-right">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r, i) => (
                    <tr key={i}>
                      <td>{fmtDate(r.date)}</td>
                      <td className="text-xs">{r.type}</td>
                      <td>{r.narration}</td>
                      <td className="text-right text-emerald-700">{r.credit ? fmtMoney(r.credit) : ""}</td>
                      <td className="text-right text-red-600">{r.debit ? fmtMoney(r.debit) : ""}</td>
                      <td className="text-right font-semibold">
                        {fmtMoney(Math.abs(r.balance))} <span className="text-xs font-normal">{r.balance >= 0 ? "Payable" : "Recoverable"}</span>
                      </td>
                    </tr>
                  ))}
                  {data.totals && (
                    <tr className="bg-gold-100/60 font-bold dark:bg-navy-800">
                      <td colSpan={3}>TOTAL</td>
                      <td className="text-right">{fmtMoney(data.totals.credit)}</td>
                      <td className="text-right">{fmtMoney(data.totals.debit)}</td>
                      <td className="text-right">{fmtMoney(Math.abs(data.totals.balance))}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function LedgerPage() {
  return (
    <Suspense>
      <Ledger />
    </Suspense>
  );
}

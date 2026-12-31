"use client";
import { useState } from "react";
import { useApi, Spinner, Empty, useDebounced } from "@/components/ui";

type Row = { id: string; action: string; entity: string; entityId: string | null; details: unknown; ip: string | null; createdAt: string; user: { name: string; email: string } | null };

export default function AuditPage() {
  const [entity, setEntity] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const { data } = useApi<{ total: number; page: number; size: number; rows: Row[]; entities: string[] }>(`/api/audit?${new URLSearchParams({ entity, q: dq, from, to, page: String(page) })}`);
  return (
    <div className="space-y-4">
      <h1 className="page-title">Activity Log</h1>
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <select className="input max-w-[180px]" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }}>
          <option value="">All areas</option>
          {data?.entities.map((e) => (
            <option key={e}>{e}</option>
          ))}
        </select>
        <input className="input max-w-[200px]" placeholder="User name" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <input type="date" className="input max-w-[160px]" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" className="input max-w-[160px]" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <div className="card print-area overflow-x-auto">
        {!data ? (
          <Spinner />
        ) : !data.rows.length ? (
          <Empty text="No activity found." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>User</th>
                <th>Action</th>
                <th>Area</th>
                <th>Details</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td className="text-xs whitespace-nowrap">{new Date(r.createdAt).toLocaleString("en-IN")}</td>
                  <td>{r.user?.name ?? "-"}</td>
                  <td className="font-semibold">{r.action}</td>
                  <td>{r.entity}</td>
                  <td className="max-w-md font-mono text-xs break-all">{r.details ? JSON.stringify(r.details) : ""}</td>
                  <td className="text-xs">{r.ip}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && data.total > data.size && (
          <div className="no-print flex items-center justify-end gap-2 p-3 text-sm">
            Page {page} of {Math.ceil(data.total / data.size)}
            <button className="btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Prev
            </button>
            <button className="btn-outline btn-sm" disabled={page >= Math.ceil(data.total / data.size)} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

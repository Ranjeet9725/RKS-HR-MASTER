"use client";
import { useState } from "react";
import { useApi, Spinner, apiFetch, toast, Empty } from "@/components/ui";

type Info = { configured: boolean; sheetId: string | null; registers: string[]; logs: { id: string; register: string; rows: number; success: boolean; message: string | null; createdAt: string }[] };

export default function SheetsPage() {
  const { data, reload } = useApi<Info>("/api/sheets");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [prev, setPrev] = useState<{ register: string; total: number; rows: (string | number)[][] } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Spinner />;
  const ready = data.configured && !!data.sheetId;
  async function sync() {
    setBusy(true);
    try {
      const r = await apiFetch<{ results: { register: string; rows: number; ok: boolean; message?: string }[] }>("/api/sheets", { body: { registers: [...sel] } });
      toast(r.results.map((x) => `${x.register}: ${x.ok ? x.rows + " rows" : "failed"}`).join(", "), r.results.every((x) => x.ok) ? "ok" : "err");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <h1 className="page-title">Google Sheets Sync</h1>
      <div className={`rounded-lg border p-3 text-sm ${ready ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-950" : "border-amber-400 bg-amber-50 dark:bg-amber-950"}`}>
        {ready ? (
          <>Ready. Spreadsheet: <span className="font-mono">{data.sheetId}</span></>
        ) : (
          <>
            Not ready: {!data.configured && "service account not set in .env (GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY). "}
            {!data.sheetId && "Google Sheet ID not set in Settings."} See README &quot;Google Sheets&quot;.
          </>
        )}
      </div>
      <p className="text-sm text-slate-500">PostgreSQL is the main database. Sync overwrites one tab per register with a fresh copy. Passwords are never sent; Aadhaar is masked.</p>
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap gap-3">
          {data.registers.map((r) => (
            <label key={r} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={sel.has(r)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(r)) n.delete(r); else n.add(r); return n; })} /> {r}
              <button className="text-xs text-navy-600 underline dark:text-gold-400" onClick={async () => setPrev(await apiFetch(`/api/sheets?preview=${r}`))}>
                preview
              </button>
            </label>
          ))}
        </div>
        <button className="btn-primary" disabled={!ready || busy} onClick={sync}>
          {busy ? "Syncing..." : sel.size ? `Sync ${sel.size} register(s)` : "Sync all registers"}
        </button>
      </div>
      {prev && (
        <div className="card overflow-x-auto">
          <div className="border-b px-3 py-2 text-sm font-bold dark:border-navy-700">
            Preview: {prev.register} ({prev.total} rows, first 20 shown) - exactly what will be written
          </div>
          <table className="table">
            <thead>
              <tr>
                {prev.rows[0]?.map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {prev.rows.slice(1).map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="card overflow-x-auto">
        <div className="border-b px-3 py-2 text-sm font-bold dark:border-navy-700">Sync history</div>
        {!data.logs.length ? (
          <Empty text="No syncs yet." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Register</th>
                <th className="text-right">Rows</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {data.logs.map((l) => (
                <tr key={l.id}>
                  <td>{new Date(l.createdAt).toLocaleString("en-IN")}</td>
                  <td>{l.register}</td>
                  <td className="text-right">{l.rows}</td>
                  <td className={l.success ? "text-emerald-600" : "text-red-600"}>{l.success ? "OK" : l.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

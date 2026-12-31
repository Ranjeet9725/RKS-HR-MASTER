"use client";
import { useState } from "react";
import { FileCode2, Download, Send, Eye, RotateCcw, Trash2 } from "lucide-react";
import { useApi, Spinner, ErrorBox, Empty, Badge, apiFetch, toast, fmtMoney, fmtDate, Modal, MONTHS } from "@/components/ui";
import { usePerms } from "@/components/usePerms";

type V = { id: string; kind: string; voucherType: string; voucherNumber: string; date: string; amount: string; narration: string; status: string; attempts: number; lastError: string | null; postedAt: string | null };
type Int = { tally: { url: string | null; companyName: string | null; liveEnabled: boolean; serverAllowsLive: boolean } };

export default function TallyPage() {
  const perms = usePerms();
  const canPost = perms.has("tally.post");
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [status, setStatus] = useState("");
  const { data, error, loading, reload } = useApi<{ rows: V[]; counts: Record<string, number> }>(`/api/tally?year=${year}&month=${month}&status=${status}`);
  const cfg = useApi<Int>("/api/integrations");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<{ voucherNumber: string; fullXml: string; lastError: string | null } | null>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [typed, setTyped] = useState("");
  const [results, setResults] = useState<{ number: string; ok: boolean; message: string }[] | null>(null);
  const [busy, setBusy] = useState(false);

  const t = cfg.data?.tally;
  const liveReady = !!(t && t.serverAllowsLive && t.liveEnabled && t.url);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function prepare() {
    setBusy(true);
    try {
      const r = await apiFetch<{ created: string[] }>("/api/tally", { body: { action: "prepare", year, month } });
      toast(r.created.length ? `${r.created.length} vouchers prepared` : "No new vouchers - everything for this month is already prepared");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  async function exportXml() {
    if (!sel.size) return toast("Select vouchers first", "err");
    const res = await fetch("/api/tally", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "export", ids: [...sel] }) });
    if (!res.ok) return toast((await res.json()).error, "err");
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Tally_Vouchers_${year}_${month}.xml`;
    a.click();
    toast("XML downloaded. Import it in TallyPrime: Gateway > Import > Vouchers.");
    setSel(new Set());
    reload();
  }
  async function post() {
    setBusy(true);
    try {
      const r = await apiFetch<{ results: { number: string; ok: boolean; message: string }[] }>("/api/tally", { body: { action: "post", ids: [...sel], confirm: typed } });
      setResults(r.results);
      setConfirmPost(false);
      setTyped("");
      setSel(new Set());
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  async function act(action: string, id: string) {
    if (action === "delete" && !confirm("Delete this prepared voucher? You can prepare it again later.")) return;
    try {
      await apiFetch("/api/tally", { body: { action, id } });
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function show(id: string) {
    try {
      setPreview(await apiFetch(`/api/tally?id=${id}`));
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  const rows = data?.rows || [];
  const selectable = rows.filter((r) => r.status !== "POSTED");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-auto">TallyPrime Vouchers</h1>
        {canPost && (
          <button className="btn-primary" disabled={busy} onClick={prepare}>
            <FileCode2 size={16} /> Prepare vouchers for {MONTHS[month - 1]} {year}
          </button>
        )}
      </div>
      <div className={`rounded-lg border p-3 text-sm ${liveReady ? "border-amber-400 bg-amber-50 dark:bg-amber-950" : "border-emerald-400 bg-emerald-50 dark:bg-emerald-950"}`}>
        {liveReady ? (
          <>
            <b>Live posting is ON</b> to {t?.url} {t?.companyName && `(company "${t.companyName}")`}. Every post needs you to type POST to confirm.
          </>
        ) : (
          <>
            <b>Dry-run mode:</b> vouchers are only exported as an XML file. Nothing is sent to TallyPrime. {!t?.serverAllowsLive && "Live posting is disabled on this server (TALLY_ALLOW_LIVE)."} {t?.serverAllowsLive && !t?.liveEnabled && "Switch it on in Integrations when ready."}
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
          {["PENDING", "EXPORTED", "POSTED", "FAILED"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <span className="text-xs text-slate-500">
          All months: {Object.entries(data?.counts || {}).map(([k, v]) => `${k} ${v}`).join(" | ") || "none"}
        </span>
        {canPost && (
          <div className="ml-auto flex gap-2">
            <button className="btn-outline" onClick={exportXml} disabled={!sel.size}>
              <Download size={16} /> Export XML ({sel.size})
            </button>
            <button className="btn-gold" onClick={() => setConfirmPost(true)} disabled={!sel.size || !liveReady} title={liveReady ? "" : "Live posting is off"}>
              <Send size={16} /> Post to Tally ({sel.size})
            </button>
          </div>
        )}
      </div>
      <ErrorBox text={error} />
      <div className="card overflow-x-auto">
        {loading && !data ? (
          <Spinner />
        ) : !rows.length ? (
          <Empty text="No vouchers for this month. Generate salary / record payments first, then click Prepare." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>
                  <input type="checkbox" checked={selectable.length > 0 && selectable.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(selectable.map((r) => r.id)) : new Set())} />
                </th>
                <th>Date</th>
                <th>No.</th>
                <th>Kind</th>
                <th>Narration</th>
                <th className="text-right">Amount</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.status !== "POSTED" && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />}</td>
                  <td>{fmtDate(r.date)}</td>
                  <td className="font-mono text-xs">{r.voucherNumber}</td>
                  <td>
                    {r.kind} <span className="text-xs text-slate-500">({r.voucherType})</span>
                  </td>
                  <td className="max-w-md">
                    {r.narration}
                    {r.lastError && <div className="text-xs text-red-600">Error: {r.lastError}</div>}
                  </td>
                  <td className="text-right">{fmtMoney(r.amount)}</td>
                  <td>
                    <Badge v={r.status === "POSTED" ? "PAID" : r.status === "FAILED" ? "REJECTED" : r.status === "EXPORTED" ? "PARTIAL" : "PENDING"} label={r.status} />
                    {r.attempts > 0 && <div className="text-[10px] text-slate-500">tries: {r.attempts}</div>}
                  </td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn-outline btn-sm" onClick={() => show(r.id)} title="Preview XML">
                      <Eye size={12} />
                    </button>{" "}
                    {canPost && r.status === "EXPORTED" && (
                      <button className="btn-outline btn-sm" onClick={() => act("mark-pending", r.id)} title="File was not imported - mark pending again">
                        <RotateCcw size={12} />
                      </button>
                    )}{" "}
                    {canPost && r.status !== "POSTED" && (
                      <button className="btn-outline btn-sm text-red-600" onClick={() => act("delete", r.id)}>
                        <Trash2 size={12} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Modal open={!!preview} onClose={() => setPreview(null)} title={`XML preview - ${preview?.voucherNumber ?? ""}`} wide>
        <pre className="max-h-[60vh] overflow-auto rounded bg-slate-900 p-3 text-xs whitespace-pre-wrap text-emerald-200">{preview?.fullXml.replace(/></g, ">\n<")}</pre>
      </Modal>
      <Modal open={confirmPost} onClose={() => setConfirmPost(false)} title="Confirm posting to TallyPrime">
        <div className="space-y-3 text-sm">
          <p>
            You are about to send <b>{sel.size}</b> voucher(s) to <b>{t?.url}</b>
            {t?.companyName && <> (company &quot;{t.companyName}&quot;)</>}. This creates entries in your real TallyPrime books.
          </p>
          <p>Already posted vouchers are skipped automatically. Type <b>POST</b> to confirm:</p>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
          <button className="btn-danger w-full" disabled={typed !== "POST" || busy} onClick={post}>
            {busy ? "Posting..." : "Post now"}
          </button>
        </div>
      </Modal>
      <Modal open={!!results} onClose={() => setResults(null)} title="Posting result / error report">
        <ul className="space-y-1 text-sm">
          {results?.map((r) => (
            <li key={r.number} className={r.ok ? "text-emerald-700" : "text-red-600"}>
              {r.number}: {r.message}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-slate-500">Failed vouchers stay selectable. Fix the cause (ledger missing in Tally, Tally closed, wrong company) and post them again to retry.</p>
      </Modal>
    </div>
  );
}

"use client";
import { useEffect, useState } from "react";
import { FileCode2, Download, Send, Eye, RotateCcw, Trash2, Laptop, KeyRound, CheckCircle2, XCircle, Copy, Link2 } from "lucide-react";
import { useApi, Spinner, ErrorBox, Empty, Badge, apiFetch, toast, fmtMoney, fmtDate, Modal, MONTHS } from "@/components/ui";
import { usePerms, useMe } from "@/components/usePerms";

type V = { id: string; kind: string; voucherType: string; voucherNumber: string; date: string; amount: string; narration: string; status: string; attempts: number; lastError: string | null; postedAt: string | null };
type Conn = { configured: boolean; online: boolean; seenAt: string | null; tallyOk: boolean; tallyUrl: string | null; companies: string[]; companyName: string | null; companyOpen: boolean | null; error: string | null; computer: string | null; version: string | null };
type Int = { tally: { url: string | null; companyName: string | null; liveEnabled: boolean; serverAllowsLive: boolean } };

export default function TallyPage() {
  const perms = usePerms();
  const canPost = perms.has("tally.post");
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [status, setStatus] = useState("");
  const { data, error, loading, reload } = useApi<{ rows: V[]; counts: Record<string, number>; connector: Conn }>(`/api/tally?year=${year}&month=${month}&status=${status}`);
  const cfg = useApi<Int>("/api/integrations");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<{ voucherNumber: string; fullXml: string; lastError: string | null } | null>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [typed, setTyped] = useState("");
  const [results, setResults] = useState<{ number: string; ok: boolean; message: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const isSuper = useMe()?.role === "SUPER_ADMIN";
  const conn = data?.connector;
  const waiting = (data?.counts.QUEUED || 0) + (data?.counts.SENDING || 0);
  // while vouchers wait for the connector, refresh every 8 s to show Tally's answer
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(reload, 8000);
    return () => clearInterval(t);
  }, [waiting, reload]);
  async function makeKey(revoke = false) {
    if (revoke ? !confirm("Remove the connector key? The connector on the laptop will stop working until a new key is made.") : conn?.configured && !confirm("Make a NEW key? The old key stops working; enter the new key in the connector on the laptop.")) return;
    try {
      const r = await apiFetch<{ key?: string }>("/api/tally", { body: { action: revoke ? "connector-revoke" : "connector-key" } });
      if (r.key) setNewKey(r.key);
      else toast("Connector key removed");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  // one-click starter for the Tally laptop: site address and key are already filled in, so it connects on double-click
  function downloadStarter() {
    if (!newKey) return;
    const site = window.location.origin;
    const bat = [
      "@echo off",
      "title RKS HR MASTER - Tally Connector",
      "cd /d \"%~dp0\"",
      "echo Connecting TallyPrime on this computer to " + site + " ...",
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest -UseBasicParsing '${site}/tally-connector.ps1' -OutFile '%~dp0tally-connector.ps1'"`,
      `powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tally-connector.ps1" -Site "${site}" -Key "${newKey}" -TallyUrl "http://localhost:9000"`,
      "pause",
      "",
    ].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bat], { type: "application/octet-stream" }));
    a.download = "Connect-Tally.bat";
    a.click();
  }
  async function send() {
    setBusy(true);
    try {
      const r = await apiFetch<{ queued: number }>("/api/tally", { body: { action: "queue", ids: [...sel], confirm: typed } });
      toast(`${r.queued} voucher(s) sent to the queue. The connector on the laptop will post them to Tally.`);
      setConfirmSend(false);
      setTyped("");
      setSel(new Set());
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }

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
  const selectable = rows.filter((r) => !["POSTED", "QUEUED", "SENDING"].includes(r.status));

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
      <div className="card space-y-2 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Laptop size={18} className="text-gold-600" />
          <b className="mr-auto">Tally Connector (laptop / PC where TallyPrime runs)</b>
          {isSuper && (
            <>
              <button className={conn?.configured ? "btn-outline btn-sm" : "btn-primary"} onClick={() => makeKey(false)}>
                {conn?.configured ? <><KeyRound size={12} /> Connect again (new key)</> : <><Link2 size={16} /> Connect Tally</>}
              </button>
              {conn?.configured && (
                <button className="btn-outline btn-sm text-red-600" onClick={() => makeKey(true)}>
                  Remove key
                </button>
              )}
            </>
          )}
        </div>
        {!conn?.configured ? (
          <p className="text-slate-600 dark:text-slate-300">
            Not connected. {isSuper ? "Click Connect Tally and follow the steps on the laptop." : "Ask the Super Admin to connect Tally."} The website cannot reach a Tally inside your laptop by itself, so a small program runs on that laptop and
            carries the vouchers you send.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <span className={conn.online ? "text-emerald-700" : "text-red-600"}>
              {conn.online ? <CheckCircle2 size={14} className="inline" /> : <XCircle size={14} className="inline" />} Connector {conn.online ? `online${conn.computer ? ` on ${conn.computer}` : ""}` : conn.seenAt ? `offline (last seen ${new Date(conn.seenAt).toLocaleString("en-IN")})` : "never connected yet"}
            </span>
            {conn.online && (
              <span className={conn.tallyOk ? "text-emerald-700" : "text-red-600"}>
                {conn.tallyOk ? `TallyPrime OK (${conn.tallyUrl})` : conn.error || "TallyPrime not reachable"}
              </span>
            )}
            {conn.online && conn.tallyOk && (
              <span className={conn.companyOpen === false ? "text-red-600" : "text-slate-600 dark:text-slate-300"}>
                Open in Tally: {conn.companies.join(", ") || "no company"}
                {conn.companyName ? (conn.companyOpen ? ` - "${conn.companyName}" is open` : ` - "${conn.companyName}" (set in Integrations) is NOT open`) : " - set the Tally company name in Integrations"}
              </span>
            )}
            {waiting > 0 && <span className="text-amber-700">{waiting} voucher(s) waiting for the connector</span>}
          </div>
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
          {["PENDING", "EXPORTED", "QUEUED", "SENDING", "POSTED", "FAILED"].map((s) => (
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
            <button className="btn-primary" onClick={() => { setTyped(""); setConfirmSend(true); }} disabled={!sel.size || !conn?.configured} title={conn?.configured ? "Send through the Tally Connector" : "Set up the Tally Connector first"}>
              <Laptop size={16} /> Send to Tally ({sel.size})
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
                  <td>{!["POSTED", "QUEUED", "SENDING"].includes(r.status) && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />}</td>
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
                    <Badge v={r.status === "POSTED" ? "PAID" : r.status === "FAILED" ? "REJECTED" : r.status === "EXPORTED" || r.status === "QUEUED" || r.status === "SENDING" ? "PARTIAL" : "PENDING"} label={r.status} />
                    {r.attempts > 0 && <div className="text-[10px] text-slate-500">tries: {r.attempts}</div>}
                  </td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn-outline btn-sm" onClick={() => show(r.id)} title="Preview XML">
                      <Eye size={12} />
                    </button>{" "}
                    {canPost && (r.status === "EXPORTED" || (r.status === "SENDING" && !conn?.online)) && (
                      <button className="btn-outline btn-sm" onClick={() => act("mark-pending", r.id)} title="File was not imported - mark pending again">
                        <RotateCcw size={12} />
                      </button>
                    )}{" "}
                    {canPost && r.status !== "POSTED" && r.status !== "SENDING" && (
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
      <Modal open={confirmSend} onClose={() => setConfirmSend(false)} title="Send to TallyPrime (through the Tally Connector)">
        <div className="space-y-3 text-sm">
          <p>
            <b>{sel.size}</b> voucher(s) will go to the Tally Connector{conn?.computer ? <> on <b>{conn.computer}</b></> : null}, which posts them into TallyPrime
            {conn?.companyName && <> company &quot;<b>{conn.companyName}</b>&quot;</>}. This creates entries in your real Tally books.
          </p>
          {!conn?.online && <p className="text-amber-700">The connector is offline right now. Vouchers will wait and go when it is started on the laptop.</p>}
          {conn?.online && conn.companyOpen === false && <p className="text-red-600">The company set in Integrations is not open in Tally. Open it in Tally first, or Tally will reject the vouchers.</p>}
          <p>Vouchers already posted are never sent again. Type <b>SEND</b> to confirm:</p>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
          <button className="btn-danger w-full" disabled={typed !== "SEND" || busy} onClick={send}>
            {busy ? "Sending..." : "Send to Tally"}
          </button>
        </div>
      </Modal>
      <Modal open={!!newKey} onClose={() => setNewKey(null)} title="Connect Tally - steps on the laptop">
        <div className="space-y-3 text-sm">
          <button className="btn-primary w-full" onClick={downloadStarter}>
            <Download size={16} /> Download Connect-Tally (ready to run)
          </button>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Copy <b>Connect-Tally.bat</b> to the laptop where TallyPrime is (pen drive / WhatsApp / email to yourself).</li>
            <li>In TallyPrime: F1 Help &gt; Settings &gt; Connectivity &gt; TallyPrime acts as <b>Both</b>, port <b>9000</b>. Open your company.</li>
            <li>Double-click <b>Connect-Tally.bat</b> (if Windows asks: More info &gt; Run anyway). Keep the black window open.</li>
            <li>This page will show <b>Connector online</b> and the company open in Tally. Then just use <b>Send to Tally</b>.</li>
          </ol>
          <p className="text-xs text-slate-500">The file holds the connector key: keep it private. Key shown only this once; if the file is lost, click Connect again. Manual way (advanced):</p>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" readOnly value={newKey ?? ""} onFocus={(e) => e.target.select()} />
            <button className="btn-outline" onClick={() => { navigator.clipboard.writeText(newKey ?? ""); toast("Key copied"); }}>
              <Copy size={14} />
            </button>
          </div>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              On the laptop with TallyPrime, open this website and download the connector:{" "}
              <a className="btn-gold btn-sm" href="/tally-connector.ps1" download>
                <Download size={12} /> Download Tally Connector
              </a>
            </li>
            <li>In TallyPrime: F1 Help &gt; Settings &gt; Connectivity &gt; TallyPrime acts as <b>Both</b>, port <b>9000</b>. Open the company.</li>
            <li>In the Downloads folder, Shift + right-click &gt; Open PowerShell window here, and run:<br /><code className="text-xs">powershell -ExecutionPolicy Bypass -File .\tally-connector.ps1</code></li>
            <li>Enter this website address ({typeof window !== "undefined" ? window.location.origin : ""}), paste the key, press Enter for Tally address.</li>
            <li>Keep that window open. This page will show &quot;Connector online&quot;.</li>
          </ol>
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

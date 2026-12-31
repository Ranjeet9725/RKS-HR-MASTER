"use client";
import { useState } from "react";
import { Upload, Send, Trash2, FileText } from "lucide-react";
import { useApi, Spinner, Empty, Badge, apiFetch, toast, fmtDate, Field, Modal } from "@/components/ui";

type Doc = { id: string; name: string; description: string | null; mimeType: string; size: number; createdAt: string };
type Msg = { id: string; to: string; toName: string | null; event: string; body: string; status: string; error: string | null; createdAt: string };
type S = { id: string; staffCode: string; name: string; phone: string | null };

export default function DocumentsPage() {
  const docs = useApi<Doc[]>("/api/documents");
  const log = useApi<Msg[]>("/api/whatsapp");
  const cfg = useApi<{ whatsapp: { enabled: boolean; live: boolean; configured: boolean } }>("/api/integrations");
  const [file, setFile] = useState<File | null>(null);
  const [desc, setDesc] = useState("");
  const [sendDoc, setSendDoc] = useState<Doc | null>(null);
  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("description", desc);
    try {
      await apiFetch("/api/documents", { body: fd });
      toast("Document saved");
      setFile(null);
      setDesc("");
      (e.target as HTMLFormElement).reset();
      docs.reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  async function del(d: Doc) {
    if (!confirm(`Delete ${d.name}?`)) return;
    try {
      await apiFetch(`/api/documents/${d.id}`, { method: "DELETE" });
      docs.reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  const w = cfg.data?.whatsapp;
  return (
    <div className="space-y-4">
      <h1 className="page-title">Documents &amp; WhatsApp</h1>
      {w && (!w.enabled || !w.live || !w.configured) && (
        <div className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm dark:bg-amber-950">
          WhatsApp sending is <b>not live</b> ({!w.enabled ? "switched off" : !w.configured ? "WhatsApp API token not set in .env" : "live switch off"}). Messages are only written to the log below as DRY RUN. Switch on in Integrations after setting up your Meta WhatsApp Business account.
        </div>
      )}
      <form onSubmit={upload} className="card flex flex-wrap items-end gap-2 p-3">
        <Field label="Save a document (PDF, image, Excel, Word - max 10 MB)">
          <input type="file" required onChange={(e) => setFile(e.target.files?.[0] || null)} accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx" />
        </Field>
        <input className="input max-w-sm" placeholder="Description (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} />
        <button className="btn-primary" disabled={!file}>
          <Upload size={16} /> Save
        </button>
      </form>
      <div className="card overflow-x-auto">
        {!docs.data ? (
          <Spinner />
        ) : !docs.data.length ? (
          <Empty text="No saved documents yet." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Description</th>
                <th>Size</th>
                <th>Saved</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {docs.data.map((d) => (
                <tr key={d.id}>
                  <td>
                    <a href={`/api/documents/${d.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-navy-600 underline dark:text-gold-400">
                      <FileText size={14} /> {d.name}
                    </a>
                  </td>
                  <td>{d.description}</td>
                  <td>{(d.size / 1024).toFixed(0)} KB</td>
                  <td>{fmtDate(d.createdAt)}</td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn-gold btn-sm" onClick={() => setSendDoc(d)}>
                      <Send size={12} /> Send on WhatsApp
                    </button>{" "}
                    <button className="btn-outline btn-sm text-red-600" onClick={() => del(d)}>
                      <Trash2 size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="card overflow-x-auto">
        <div className="flex items-center justify-between border-b px-3 py-2 text-sm font-bold dark:border-navy-700">
          WhatsApp message log
          <button className="btn-outline btn-sm" onClick={log.reload}>
            Refresh
          </button>
        </div>
        {!log.data?.length ? (
          <Empty text="No messages yet." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>To</th>
                <th>Event</th>
                <th>Message</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {log.data.map((m) => (
                <tr key={m.id}>
                  <td className="text-xs whitespace-nowrap">{new Date(m.createdAt).toLocaleString("en-IN")}</td>
                  <td>
                    {m.toName} <span className="font-mono text-xs">{m.to}</span>
                  </td>
                  <td className="text-xs">{m.event}</td>
                  <td className="max-w-md text-xs whitespace-pre-wrap">{m.body}</td>
                  <td>
                    <Badge v={m.status === "SENT" ? "PAID" : m.status === "FAILED" ? "REJECTED" : "PENDING"} label={m.status.replace("_", " ")} />
                    {m.error && <div className="text-[10px] text-slate-500">{m.error}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <SendModal doc={sendDoc} onClose={() => setSendDoc(null)} onDone={log.reload} />
    </div>
  );
}

function SendModal({ doc, onClose, onDone }: { doc: Doc | null; onClose: () => void; onDone: () => void }) {
  const staff = useApi<{ rows: S[] }>(doc ? "/api/staff?size=500&status=ACTIVE" : null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [numbers, setNumbers] = useState("");
  const [caption, setCaption] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const list = (staff.data?.rows || []).filter((s) => !q || (s.name + s.staffCode).toLowerCase().includes(q.toLowerCase()));
  async function send() {
    if (!doc) return;
    setBusy(true);
    try {
      const r = await apiFetch<{ results: { status: string }[] }>(`/api/documents/${doc.id}`, { body: { staffIds: [...sel], numbers, caption } });
      const c = (s: string) => r.results.filter((x) => x.status === s).length;
      toast(`Sent ${c("SENT")}, dry-run ${c("DRY_RUN")}, failed ${c("FAILED")}, skipped ${c("SKIPPED")}`);
      setSel(new Set());
      setNumbers("");
      onClose();
      onDone();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={!!doc} onClose={onClose} title={`Send "${doc?.name ?? ""}" on WhatsApp`} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="mb-2 flex gap-2">
            <input className="input" placeholder="Search staff" value={q} onChange={(e) => setQ(e.target.value)} />
            <button type="button" className="btn-outline btn-sm" onClick={() => setSel(new Set(list.filter((s) => s.phone).map((s) => s.id)))}>
              All
            </button>
            <button type="button" className="btn-outline btn-sm" onClick={() => setSel(new Set())}>
              None
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto rounded border text-sm dark:border-navy-700">
            {list.map((s) => (
              <label key={s.id} className="flex items-center gap-2 border-b px-2 py-1 dark:border-navy-800">
                <input type="checkbox" disabled={!s.phone} checked={sel.has(s.id)} onChange={() => setSel((x) => { const n = new Set(x); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })} />
                {s.name} <span className="text-xs text-slate-500">{s.phone || "no mobile saved"}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <Field label="Other numbers (comma separated)">
            <textarea className="input" rows={3} value={numbers} onChange={(e) => setNumbers(e.target.value)} placeholder="98xxxxxxxx, 97xxxxxxxx" />
          </Field>
          <Field label="Message / caption">
            <textarea className="input" rows={3} value={caption} onChange={(e) => setCaption(e.target.value)} />
          </Field>
          <p className="text-sm">
            Recipients: <b>{sel.size + numbers.split(/[,\s]+/).filter(Boolean).length}</b>
          </p>
          <button className="btn-primary w-full" disabled={busy} onClick={send}>
            <Send size={16} /> {busy ? "Sending..." : "Send"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

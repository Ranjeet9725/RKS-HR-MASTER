"use client";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { Plus, FileText, Send, Trash2, Pencil } from "lucide-react";
import { useApi, Spinner, Empty, apiFetch, toast, Field, Modal, fmtDate } from "@/components/ui";
import { StaffSelect } from "@/components/StaffSelect";

type Tpl = { id: string; name: string; category: string; title: string; body: string; forStaff: boolean; active: boolean; fields: string[] };
type Data = { templates: Tpl[]; autoFields: Record<string, string>; categories: string[] };
type Issued = { id: string; refNo: string; title: string; date: string; staff: { name: string; staffCode: string } | null };

export default function LettersPage() {
  const { data, reload } = useApi<Data>("/api/letters");
  const issued = useApi<Issued[]>("/api/letters?issued=1");
  const [tab, setTab] = useState<"issue" | "register" | "templates">("issue");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-auto">HR Letters &amp; Forms</h1>
        <div className="flex rounded-lg border border-slate-300 p-0.5 dark:border-navy-600">
          {(
            [
              ["issue", "Make letter"],
              ["register", "Issued letters"],
              ["templates", "Formats (templates)"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={clsx("rounded-md px-3 py-1 text-sm", tab === k ? "bg-navy-800 text-white dark:bg-gold-500 dark:text-navy-950" : "")}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {!data ? <Spinner /> : tab === "issue" ? <Issue data={data} onIssued={() => { issued.reload(); setTab("register"); }} /> : tab === "register" ? <Register rows={issued.data} reload={issued.reload} /> : <Templates data={data} reload={reload} />}
    </div>
  );
}

function Issue({ data, onIssued }: { data: Data; onIssued: () => void }) {
  const active = data.templates.filter((t) => t.active);
  const [tid, setTid] = useState(active[0]?.id || "");
  const t = active.find((x) => x.id === tid);
  const [staffId, setStaffId] = useState("");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [auto, setAuto] = useState<Record<string, string>>({});
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    apiFetch<Record<string, string>>("/api/letters", { body: { action: "values", staffId } }).then(setAuto).catch(() => setAuto({}));
    setText(null);
  }, [staffId, tid]);
  const extra = (t?.fields || []).filter((f) => !(f in data.autoFields));
  async function preview() {
    try {
      const r = await apiFetch<{ text: string }>("/api/letters", { body: { action: "preview", templateId: tid, staffId, values: vals } });
      setText(r.text);
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function issue(e: React.FormEvent) {
    e.preventDefault();
    if (text === null) return toast("Click Preview first", "err");
    setBusy(true);
    try {
      // the reviewed (and possibly edited) text is issued as-is
      const l = await apiFetch<{ id: string; refNo: string }>("/api/letters", { body: { action: "issue", templateId: tid, staffId, values: vals, body: text } });
      toast(`Letter issued: ${l.refNo}`);
      window.open(`/api/letters/${l.id}`, "_blank");
      setVals({});
      setText(null);
      onIssued();
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  if (!active.length) return <Empty text="No active formats. Add one in Formats." />;
  return (
    <form onSubmit={issue} data-hotkey-save className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <div className="card space-y-3 p-4">
        <Field label="Letter / form">
          <select className="input" value={tid} onChange={(e) => { setTid(e.target.value); setVals({}); }}>
            {active.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        {t?.forStaff && (
          <Field label="Staff">
            <StaffSelect value={staffId} all onChange={setStaffId} />
          </Field>
        )}
        {extra.map((f) => (
          <Field key={f} label={f.replace(/([A-Z])/g, " $1")}>
            {/reason|details|issue/i.test(f) ? (
              <textarea className="input" rows={3} value={vals[f] || ""} onChange={(e) => { setVals({ ...vals, [f]: e.target.value }); setText(null); }} />
            ) : (
              <input className="input" type={/date/i.test(f) ? "date" : "text"} value={vals[f] || ""} onChange={(e) => { setVals({ ...vals, [f]: /date/i.test(f) ? e.target.value.split("-").reverse().join("-") : e.target.value }); setText(null); }} />
            )}
          </Field>
        ))}
        {(t?.fields || []).some((f) => f in data.autoFields) && (
          <div className="rounded bg-slate-50 p-2 text-xs dark:bg-navy-800">
            <b>Filled automatically:</b>{" "}
            {(t?.fields || [])
              .filter((f) => f in data.autoFields)
              .map((f) => `${data.autoFields[f]}: ${auto[f] || "-"}`)
              .join(" | ")}
          </div>
        )}
        <button type="button" className="btn-outline w-full" onClick={preview}>
          Preview
        </button>
        <button className="btn-primary w-full" disabled={busy || text === null}>
          <FileText size={16} /> Issue &amp; open PDF (Ctrl+S)
        </button>
      </div>
      <div className="card p-4">
        <div className="mb-2 text-sm font-bold">{t?.title}</div>
        {text === null ? (
          <p className="text-sm text-slate-500">Fill the details and click Preview. You can edit the text here before issuing. Blank fields print as ________.</p>
        ) : (
          <textarea className="input min-h-[60vh] font-serif text-sm" value={text} onChange={(e) => setText(e.target.value)} />
        )}
      </div>
    </form>
  );
}

function Register({ rows, reload }: { rows: Issued[] | null; reload: () => void }) {
  async function wa(id: string) {
    try {
      const r = await apiFetch<{ status: string; error?: string }>(`/api/letters/${id}`, { method: "POST" });
      toast(`WhatsApp: ${r.status}${r.error ? " - " + r.error : ""}`, r.status === "FAILED" ? "err" : "ok");
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function del(id: string) {
    if (!confirm("Remove this letter from the register?")) return;
    await apiFetch(`/api/letters/${id}`, { method: "DELETE" }).catch((e) => toast(e.message, "err"));
    reload();
  }
  if (!rows) return <Spinner />;
  if (!rows.length) return <div className="card"><Empty text="No letters issued yet." /></div>;
  return (
    <div className="card overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Ref No.</th>
            <th>Letter</th>
            <th>Staff</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.id}>
              <td>{fmtDate(l.date)}</td>
              <td className="font-mono text-xs">{l.refNo}</td>
              <td>{l.title}</td>
              <td>{l.staff ? `${l.staff.name} (${l.staff.staffCode})` : "All staff"}</td>
              <td className="whitespace-nowrap text-right">
                <a className="btn-outline btn-sm" href={`/api/letters/${l.id}`} target="_blank" rel="noreferrer">
                  <FileText size={12} /> PDF / Print
                </a>{" "}
                {l.staff && (
                  <button className="btn-gold btn-sm" onClick={() => wa(l.id)}>
                    <Send size={12} /> WhatsApp
                  </button>
                )}{" "}
                <button className="btn-outline btn-sm text-red-600" onClick={() => del(l.id)}>
                  <Trash2 size={12} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Templates({ data, reload }: { data: Data; reload: () => void }) {
  const [edit, setEdit] = useState<Partial<Tpl> | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/letters", { body: { action: "save-template", ...edit, forStaff: edit?.forStaff !== false, active: edit?.active !== false } });
      toast("Format saved");
      setEdit(null);
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  async function del(t: Tpl) {
    if (!confirm(`Delete format "${t.name}"? Issued letters stay in the register.`)) return;
    await apiFetch("/api/letters", { body: { action: "delete-template", id: t.id } }).catch((e) => toast(e.message, "err"));
    reload();
  }
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button className="btn-primary" data-hotkey-new onClick={() => setEdit({ category: "OTHER", forStaff: true, active: true, body: "Date: {{date}}\n\nTo,\n{{name}} ({{staffCode}})\n\n" })}>
          <Plus size={16} /> New format
        </button>
      </div>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Fields to fill</th>
              <th>Active</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.templates.map((t) => (
              <tr key={t.id}>
                <td className="font-medium">{t.name}</td>
                <td>{t.category}</td>
                <td className="text-xs">{t.fields.filter((f) => !(f in data.autoFields)).join(", ") || "-"}</td>
                <td>{t.active ? "Yes" : "No"}</td>
                <td className="whitespace-nowrap text-right">
                  <button className="btn-outline btn-sm" onClick={() => setEdit(t)}>
                    <Pencil size={12} /> Edit
                  </button>{" "}
                  <button className="btn-outline btn-sm text-red-600" onClick={() => del(t)}>
                    <Trash2 size={12} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit format" : "New format"} wide>
        {edit && (
          <form onSubmit={save} data-hotkey-save className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Name">
                <input className="input" required value={edit.name || ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              </Field>
              <Field label="Type">
                <select className="input" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                  {data.categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Heading printed on letter">
                <input className="input" required value={edit.title || ""} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
              </Field>
            </div>
            <Field label="Text - use {{field}} for blanks">
              <textarea className="input min-h-[45vh] font-mono text-xs" required value={edit.body || ""} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
            </Field>
            <div className="rounded bg-slate-50 p-2 text-xs dark:bg-navy-800">
              <b>Auto fields:</b> {Object.keys(data.autoFields).map((k) => `{{${k}}}`).join(" ")}. Any other {"{{name}}"} becomes a box to fill when making the letter.
            </div>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={edit.forStaff !== false} onChange={(e) => setEdit({ ...edit, forStaff: e.target.checked })} /> For one staff (uncheck for notices to all)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active
              </label>
            </div>
            <button className="btn-primary">Save format</button>
          </form>
        )}
      </Modal>
    </div>
  );
}

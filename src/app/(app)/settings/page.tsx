"use client";
import { useEffect, useState } from "react";
import { Trash2, Plus } from "lucide-react";
import { useApi, Spinner, apiFetch, toast, Field, fmtDate } from "@/components/ui";
import { BrandMark } from "@/components/Brand";

type Company = { id: string; code: string; name: string; tagline: string | null; address: string | null; phone: string | null; email: string | null; logo: string | null; weeklyOff: number; sheetId: string | null };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function SettingsPage() {
  const { data, reload } = useApi<Company>("/api/settings");
  const [v, setV] = useState<Company | null>(null);
  useEffect(() => setV(data), [data]);
  const [busy, setBusy] = useState(false);

  function onLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f || !v) return;
    if (!/image\/(png|jpeg)/.test(f.type)) return toast("Choose a PNG or JPG image", "err");
    if (f.size > 300_000) return toast("Logo must be under 300 KB", "err");
    const r = new FileReader();
    r.onload = () => setV({ ...v, logo: String(r.result) });
    r.readAsDataURL(f);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!v) return;
    setBusy(true);
    try {
      await apiFetch("/api/settings", { method: "PUT", body: v });
      toast("Settings saved. Reloading to apply logo/name.");
      setTimeout(() => window.location.reload(), 800);
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  if (!v) return <Spinner />;
  const set = (k: keyof Company) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="space-y-4">
      <h1 className="page-title">Settings</h1>
      <form onSubmit={save} data-hotkey-save className="card space-y-4 p-4">
        <h3 className="text-sm font-bold text-navy-700 dark:text-gold-300">Company ({v.code})</h3>
        <div className="flex items-center gap-4">
          <BrandMark size={64} logo={v.logo} />
          <div className="space-y-1 text-sm">
            <input type="file" accept="image/png,image/jpeg" onChange={onLogo} />
            {v.logo && (
              <button type="button" className="btn-outline btn-sm" onClick={() => setV({ ...v, logo: null })}>
                Remove logo
              </button>
            )}
            <p className="text-xs text-slate-500">PNG/JPG under 300 KB. Shown in the sidebar, salary slips and reports.</p>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Company name">
            <input className="input" required value={v.name} onChange={set("name")} />
          </Field>
          <Field label="Tagline">
            <input className="input" value={v.tagline ?? ""} onChange={set("tagline")} />
          </Field>
          <Field label="Address" className="md:col-span-2">
            <textarea className="input" rows={2} value={v.address ?? ""} onChange={set("address")} />
          </Field>
          <Field label="Phone">
            <input className="input" value={v.phone ?? ""} onChange={set("phone")} />
          </Field>
          <Field label="Email">
            <input className="input" value={v.email ?? ""} onChange={set("email")} />
          </Field>
          <Field label="Weekly off day">
            <select className="input" value={v.weeklyOff} onChange={set("weeklyOff")}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Google Sheet ID (for sync)">
            <input className="input" value={v.sheetId ?? ""} onChange={set("sheetId")} placeholder="from the sheet URL /d/<ID>/edit" />
          </Field>
        </div>
        <p className="text-xs text-slate-500">Changing the weekly off affects salaries generated after the change only.</p>
        <button className="btn-primary" disabled={busy}>
          {busy ? "Saving..." : "Save settings (Ctrl+S)"}
        </button>
      </form>
      <div className="grid gap-4 lg:grid-cols-2">
        <Departments />
        <Holidays />
      </div>
    </div>
  );
  void reload;
}

function Departments() {
  const { data, reload } = useApi<{ id: string; name: string; _count: { staff: number } }[]>("/api/departments");
  const [name, setName] = useState("");
  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/departments", { body: { name } });
      setName("");
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  async function del(id: string) {
    if (!confirm("Delete this department?")) return;
    try {
      await apiFetch("/api/departments", { body: { action: "delete", id } });
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  return (
    <div className="card p-4">
      <h3 className="mb-3 text-sm font-bold text-navy-700 dark:text-gold-300">Departments</h3>
      <form onSubmit={add} className="mb-3 flex gap-2">
        <input className="input" placeholder="New department" value={name} onChange={(e) => setName(e.target.value)} required />
        <button className="btn-primary">
          <Plus size={14} /> Add
        </button>
      </form>
      <ul className="divide-y text-sm dark:divide-navy-800">
        {data?.map((d) => (
          <li key={d.id} className="flex items-center justify-between py-1.5">
            <span>
              {d.name} <span className="text-xs text-slate-500">({d._count.staff} staff)</span>
            </span>
            <button className="btn-outline btn-sm text-red-600" onClick={() => del(d.id)}>
              <Trash2 size={12} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Holidays() {
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, reload } = useApi<{ id: string; date: string; name: string }[]>(`/api/holidays?year=${year}`);
  const [v, setV] = useState({ date: "", name: "" });
  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/holidays", { body: v });
      setV({ date: "", name: "" });
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  async function del(id: string) {
    if (!confirm("Delete this holiday?")) return;
    try {
      await apiFetch("/api/holidays", { body: { action: "delete", id } });
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="mr-auto text-sm font-bold text-navy-700 dark:text-gold-300">Holidays (paid)</h3>
        <input type="number" className="input w-24 py-1" value={year} onChange={(e) => setYear(+e.target.value)} />
      </div>
      <form onSubmit={add} className="mb-3 flex gap-2">
        <input type="date" className="input max-w-[160px]" required value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />
        <input className="input" placeholder="Holiday name" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        <button className="btn-primary">
          <Plus size={14} />
        </button>
      </form>
      <ul className="divide-y text-sm dark:divide-navy-800">
        {data?.length === 0 && <li className="py-2 text-slate-500">No holidays for {year}.</li>}
        {data?.map((h) => (
          <li key={h.id} className="flex items-center justify-between py-1.5">
            <span>
              {fmtDate(h.date)} - {h.name}
            </span>
            <button className="btn-outline btn-sm text-red-600" onClick={() => del(h.id)}>
              <Trash2 size={12} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

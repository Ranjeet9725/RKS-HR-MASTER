"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { useApi, Spinner, Badge, apiFetch, toast, Field, Modal, fmtDate } from "@/components/ui";

type C = { id: string; code: string; name: string; address: string | null; active: boolean; createdAt: string; _count: { staff: number; users: number } };

export default function CompaniesPage() {
  const { data, error, reload } = useApi<C[]>("/api/companies");
  const [show, setShow] = useState(false);
  const [v, setV] = useState({ code: "", name: "", address: "" });
  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/companies", { body: v });
      toast("Company created. Switch to it from the top bar.");
      setShow(false);
      setV({ code: "", name: "", address: "" });
      reload();
      setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  async function toggle(c: C) {
    if (!confirm(`${c.active ? "Deactivate" : "Activate"} ${c.name}?`)) return;
    try {
      await apiFetch("/api/companies", { body: { action: "toggle", id: c.id } });
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  if (error) return <p className="text-red-600">{error}</p>;
  return (
    <div className="space-y-4">
      <div className="flex items-center">
        <h1 className="page-title mr-auto">Companies</h1>
        <button className="btn-primary" data-hotkey-new onClick={() => setShow(true)}>
          <Plus size={16} /> New company
        </button>
      </div>
      <p className="text-sm text-slate-500">Each company has its own staff, attendance, payroll and settings. Super Admin switches company from the top bar; other users belong to one company.</p>
      <div className="card overflow-x-auto">
        {!data ? (
          <Spinner />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Address</th>
                <th className="text-right">Staff</th>
                <th className="text-right">Users</th>
                <th>Created</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id}>
                  <td className="font-mono">{c.code}</td>
                  <td className="font-medium">{c.name}</td>
                  <td>{c.address}</td>
                  <td className="text-right">{c._count.staff}</td>
                  <td className="text-right">{c._count.users}</td>
                  <td>{fmtDate(c.createdAt)}</td>
                  <td>
                    <Badge v={c.active ? "ACTIVE" : "INACTIVE"} />
                  </td>
                  <td className="text-right">
                    <button className="btn-outline btn-sm" onClick={() => toggle(c)}>
                      {c.active ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Modal open={show} onClose={() => setShow(false)} title="New company">
        <form onSubmit={create} data-hotkey-save className="space-y-3">
          <Field label="Short code (used in staff IDs, e.g. DGC)">
            <input className="input uppercase" required maxLength={8} value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} />
          </Field>
          <Field label="Company name">
            <input className="input" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
          </Field>
          <Field label="Address">
            <textarea className="input" rows={2} value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} />
          </Field>
          <button className="btn-primary w-full">Create</button>
        </form>
      </Modal>
    </div>
  );
}

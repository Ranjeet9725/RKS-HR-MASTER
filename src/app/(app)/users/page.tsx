"use client";
import { useState } from "react";
import clsx from "clsx";
import { Plus, Link2, Copy } from "lucide-react";
import { useApi, Spinner, ErrorBox, Badge, apiFetch, toast, Field, Modal } from "@/components/ui";
import { StaffSelect } from "@/components/StaffSelect";
import { useMe } from "@/components/usePerms";
import { ROLE_LABEL, RoleName } from "@/lib/permissions";

type U = { id: string; name: string; email: string; username: string | null; role: RoleName; active: boolean; lastLoginAt: string | null; staff: { name: string; staffCode: string } | null; company: { name: string } | null };

export default function UsersPage() {
  const me = useMe();
  const [tab, setTab] = useState<"users" | "perms" | "logins">("users");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-auto">Users &amp; Roles</h1>
        <div className="flex rounded-lg border border-slate-300 p-0.5 dark:border-navy-600">
          {(
            [
              ["users", "Users"],
              ["perms", "Role permissions"],
              ["logins", "Login history"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={clsx("rounded-md px-3 py-1 text-sm", tab === k ? "bg-navy-800 text-white dark:bg-gold-500 dark:text-navy-950" : "")}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {tab === "users" && <Users isSuper={me?.role === "SUPER_ADMIN"} myId={me?.id} />}
      {tab === "perms" && <Perms isSuper={me?.role === "SUPER_ADMIN"} />}
      {tab === "logins" && <Logins />}
    </div>
  );
}

function LinkBox({ link, note }: { link: string; note: string }) {
  return (
    <div className="space-y-2 rounded-lg border border-gold-400 bg-gold-100/50 p-3 text-sm dark:bg-navy-800">
      <p>{note}</p>
      <div className="flex gap-2">
        <input className="input font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn-outline btn-sm" onClick={() => navigator.clipboard.writeText(link).then(() => toast("Link copied"))}>
          <Copy size={14} />
        </button>
      </div>
    </div>
  );
}

function Users({ isSuper, myId }: { isSuper: boolean; myId?: string }) {
  const { data, error, reload } = useApi<U[]>("/api/users");
  const [create, setCreate] = useState(false);
  const [edit, setEdit] = useState<U | null>(null);
  const [link, setLink] = useState<{ link: string; note: string } | null>(null);
  async function resetLink(u: U) {
    try {
      setLink(await apiFetch("/api/users", { body: { action: "reset-link", id: u.id } }));
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  return (
    <>
      <div className="flex justify-end">
        <button className="btn-primary" data-hotkey-new onClick={() => setCreate(true)}>
          <Plus size={16} /> New user
        </button>
      </div>
      <ErrorBox text={error} />
      {link && <LinkBox {...link} />}
      <div className="card overflow-x-auto">
        {!data ? (
          <Spinner />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Linked staff</th>
                <th>Last login</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id}>
                  <td className="font-medium">
                    {u.name} {u.id === myId && <span className="text-xs text-slate-500">(you)</span>}
                  </td>
                  <td>
                    {u.email}
                    {u.username && <div className="text-xs text-slate-500">ID: {u.username}</div>}
                  </td>
                  <td>{ROLE_LABEL[u.role]}</td>
                  <td>{u.staff ? `${u.staff.name} (${u.staff.staffCode})` : ""}</td>
                  <td>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("en-IN") : "Never"}</td>
                  <td>
                    <Badge v={u.active ? "ACTIVE" : "INACTIVE"} />
                  </td>
                  <td className="whitespace-nowrap text-right">
                    {(isSuper || u.role !== "SUPER_ADMIN") && (
                      <>
                        <button className="btn-outline btn-sm" onClick={() => setEdit(u)}>
                          Edit
                        </button>{" "}
                        <button className="btn-outline btn-sm" onClick={() => resetLink(u)} title="Create one-time password reset link">
                          <Link2 size={12} /> Reset link
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <CreateUser open={create} isSuper={isSuper} onClose={() => setCreate(false)} onDone={(l) => { setLink(l); reload(); }} />
      <EditUser user={edit} isSuper={isSuper} onClose={() => setEdit(null)} onDone={reload} />
    </>
  );
}

function CreateUser({ open, isSuper, onClose, onDone }: { open: boolean; isSuper: boolean; onClose: () => void; onDone: (l: { link: string; note: string }) => void }) {
  const [v, setV] = useState({ name: "", email: "", role: "HR_ADMIN", staffId: "" });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await apiFetch<{ link: string; note: string }>("/api/users", { body: { action: "create", ...v } });
      onDone(r);
      onClose();
      setV({ name: "", email: "", role: "HR_ADMIN", staffId: "" });
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="New user">
      <form onSubmit={submit} data-hotkey-save className="space-y-3">
        <Field label="Role">
          <select className="input" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>
            {isSuper && <option value="SUPER_ADMIN">Super Admin</option>}
            <option value="HR_ADMIN">HR Admin</option>
            <option value="ACCOUNTANT">Accountant</option>
            <option value="STAFF">Staff (self-service portal)</option>
          </select>
        </Field>
        {v.role === "STAFF" && (
          <Field label="Staff record">
            <StaffSelect value={v.staffId} onChange={(id) => setV({ ...v, staffId: id })} />
          </Field>
        )}
        <Field label="Name">
          <input className="input" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="Email (login id)">
          <input type="email" className="input" required value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
        </Field>
        <p className="text-xs text-slate-500">No password is typed here. After saving you get a one-time link; the user opens it and sets their own password.</p>
        <button className="btn-primary w-full">Create user</button>
      </form>
    </Modal>
  );
}

function EditUser({ user, isSuper, onClose, onDone }: { user: U | null; isSuper: boolean; onClose: () => void; onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [mustChange, setMustChange] = useState(true);
  async function setPassword() {
    if (!user) return;
    try {
      await apiFetch("/api/users", { body: { action: "set-password", id: user.id, password: pw, mustChange } });
      toast("Password changed");
      setPw("");
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  const [v, setV] = useState<{ name: string; username: string; role: string; active: boolean } | null>(null);
  const cur = v ?? (user ? { name: user.name, username: user.username ?? "", role: user.role, active: user.active } : null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !cur) return;
    try {
      await apiFetch("/api/users", { body: { action: "update", id: user.id, ...cur } });
      toast("User updated");
      setV(null);
      onClose();
      onDone();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  return (
    <Modal open={!!user} onClose={() => { setV(null); onClose(); }} title={`Edit ${user?.email ?? ""}`}>
      {cur && (
        <>
        <form onSubmit={submit} data-hotkey-save className="space-y-3">
          <Field label="Name">
            <input className="input" value={cur.name} onChange={(e) => setV({ ...cur, name: e.target.value })} />
          </Field>
          <Field label="Username (login ID, optional)">
            <input className="input" value={cur.username} onChange={(e) => setV({ ...cur, username: e.target.value })} placeholder="e.g. Ranjeet_admin_hr" />
          </Field>
          <Field label="Role">
            <select className="input" value={cur.role} onChange={(e) => setV({ ...cur, role: e.target.value })}>
              {isSuper && <option value="SUPER_ADMIN">Super Admin</option>}
              <option value="HR_ADMIN">HR Admin</option>
              <option value="ACCOUNTANT">Accountant</option>
              <option value="STAFF">Staff</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={cur.active} onChange={(e) => setV({ ...cur, active: e.target.checked })} /> Account active (unticked = cannot login)
          </label>
          <button className="btn-primary w-full">Save</button>
        </form>
          <div className="mt-4 space-y-2 border-t pt-3 dark:border-navy-700">
            <div className="text-sm font-bold">Set new password</div>
            <input type="password" autoComplete="new-password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="8+ characters, letters and numbers" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} /> Ask user to change it at next login
            </label>
            <button type="button" className="btn-gold" disabled={pw.length < 8} onClick={setPassword}>
              Change password
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function Perms({ isSuper }: { isSuper: boolean }) {
  const { data, reload } = useApi<{ permissions: Record<string, string>; matrix: Record<string, string[]> }>("/api/users/permissions");
  async function toggle(role: string, permission: string, on: boolean) {
    try {
      await apiFetch("/api/users/permissions", { body: { role, permission, on } });
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  if (!data) return <Spinner />;
  const roles = ["SUPER_ADMIN", "HR_ADMIN", "ACCOUNTANT", "STAFF"] as const;
  return (
    <div className="card overflow-x-auto">
      {!isSuper && <p className="p-3 text-sm text-slate-500">Only Super Admin can change permissions.</p>}
      <table className="table">
        <thead>
          <tr>
            <th>Permission</th>
            {roles.map((r) => (
              <th key={r} className="text-center">
                {ROLE_LABEL[r]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Object.entries(data.permissions).map(([k, label]) => (
            <tr key={k}>
              <td>
                {label} <span className="font-mono text-xs text-slate-400">{k}</span>
              </td>
              {roles.map((r) => {
                const on = data.matrix[r]?.includes(k);
                return (
                  <td key={r} className="text-center">
                    <input type="checkbox" checked={!!on} disabled={!isSuper || r === "SUPER_ADMIN"} onChange={(e) => toggle(r, k, e.target.checked)} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="p-3 text-xs text-slate-500">Staff users always get their own self-service portal (profile, attendance, leave, salary slips, ledger) regardless of these settings.</p>
    </div>
  );
}

function Logins() {
  const { data } = useApi<{ id: string; email: string; success: boolean; reason: string | null; ip: string | null; userAgent: string | null; createdAt: string }[]>("/api/users/logins");
  if (!data) return <Spinner />;
  return (
    <div className="card overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Email</th>
            <th>Result</th>
            <th>IP</th>
            <th>Browser</th>
          </tr>
        </thead>
        <tbody>
          {data.map((l) => (
            <tr key={l.id}>
              <td>{new Date(l.createdAt).toLocaleString("en-IN")}</td>
              <td>{l.email}</td>
              <td className={l.success ? "text-emerald-600" : "text-red-600"}>{l.success ? "Success" : `Failed: ${l.reason}`}</td>
              <td>{l.ip}</td>
              <td className="max-w-xs truncate text-xs" title={l.userAgent ?? ""}>
                {l.userAgent}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

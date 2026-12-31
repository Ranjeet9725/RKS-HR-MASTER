"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { BrandBlock } from "@/components/Brand";
import { useMe } from "@/components/usePerms";

function AccountForm() {
  const first = useSearchParams().get("first") === "1";
  const me = useMe();
  const [v, setV] = useState({ currentPassword: "", newPassword: "", repeat: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (v.newPassword !== v.repeat) return setMsg({ ok: false, text: "New passwords do not match" });
    const r = await fetch("/api/auth/me", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "change-password", ...v }) });
    const d = await r.json();
    if (!r.ok) return setMsg({ ok: false, text: d.error });
    setMsg({ ok: true, text: "Password changed." });
    setV({ currentPassword: "", newPassword: "", repeat: "" });
  }
  return (
    <div className="card w-full max-w-md space-y-4 p-6">
      <BrandBlock dark={false} />
      <h1 className="text-lg font-bold">My account</h1>
      {me && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {me.name} - {me.role.replace("_", " ")}
        </p>
      )}
      {first && <p className="rounded bg-gold-100 p-2 text-sm text-navy-800">Please set a new password to continue.</p>}
      <form onSubmit={submit} className="space-y-3">
        <input className="input" type="password" autoComplete="current-password" placeholder="Current password" required value={v.currentPassword} onChange={(e) => setV({ ...v, currentPassword: e.target.value })} />
        <input className="input" type="password" autoComplete="new-password" placeholder="New password (8+ chars, letters and numbers)" required value={v.newPassword} onChange={(e) => setV({ ...v, newPassword: e.target.value })} />
        <input className="input" type="password" autoComplete="new-password" placeholder="Repeat new password" required value={v.repeat} onChange={(e) => setV({ ...v, repeat: e.target.value })} />
        {msg && <p className={msg.ok ? "text-sm text-emerald-600" : "text-sm text-red-600"}>{msg.text}</p>}
        <button className="btn-primary w-full">Change password</button>
      </form>
      <Link href={me?.role === "STAFF" ? "/portal" : "/dashboard"} className="block text-center text-sm text-navy-600 hover:underline dark:text-gold-400">
        Back
      </Link>
    </div>
  );
}

export default function AccountPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Suspense>
        <AccountForm />
      </Suspense>
    </div>
  );
}

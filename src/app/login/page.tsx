"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { BrandBlock } from "@/components/Brand";

function LoginForm() {
  const sp = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(d.error || "Login failed");
    if (d.mustChangePassword) return (window.location.href = "/account?first=1");
    const next = sp.get("next");
    window.location.href = d.role === "STAFF" ? "/portal" : next && next.startsWith("/") ? next : "/dashboard";
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="label">Login ID (username, email or mobile)</label>
        <input className="input" type="text" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </div>
      <div>
        <label className="label">Password</label>
        <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
      <button className="btn-primary w-full py-2.5" disabled={busy}>
        {busy ? "Signing in..." : "Sign in"}
      </button>
      <div className="text-center text-sm">
        <Link href="/forgot-password" className="text-navy-600 hover:underline dark:text-gold-400">
          Forgot password?
        </Link>
        <span className="mx-2 text-slate-400">|</span>
        <Link href="/signup" className="text-navy-600 hover:underline dark:text-gold-400">
          Staff sign-up (OTP)
        </Link>
      </div>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="grid min-h-screen md:grid-cols-2">
      <div className="hidden flex-col justify-between bg-gradient-to-br from-navy-900 via-navy-800 to-navy-700 p-10 md:flex">
        <BrandBlock />
        <div className="space-y-3 text-navy-100">
          <h2 className="text-3xl font-bold text-white">Staff, attendance, leave &amp; payroll in one place.</h2>
          <p className="max-w-md text-sm">Attendance-based salary, advances and loans, salary slips, staff ledger, reports and staff self-service.</p>
        </div>
        <div className="text-xs text-navy-200">Owner: Ranjeet Kumar Sharma</div>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="card w-full max-w-sm p-6">
          <div className="mb-6 md:hidden">
            <BrandBlock dark={false} />
          </div>
          <h1 className="mb-1 text-lg font-bold text-navy-800 dark:text-gold-300">Sign in</h1>
          <p className="mb-5 text-sm text-slate-500">Use the account given by your admin.</p>
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

"use client";
import { useState } from "react";
import Link from "next/link";
import { BrandBlock } from "@/components/Brand";

export default function SignupPage() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function call(body: object) {
    setBusy(true);
    setMsg(null);
    const r = await fetch("/api/auth/otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    return { ok: r.ok, d };
  }
  async function request(e: React.FormEvent) {
    e.preventDefault();
    const { ok, d } = await call({ action: "request", phone });
    setMsg({ ok, text: d.message || d.error });
    if (ok) setStep(2);
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (p1 !== p2) return setMsg({ ok: false, text: "Passwords do not match" });
    const { ok, d } = await call({ action: "verify", phone, code, password: p1 });
    if (!ok) return setMsg({ ok: false, text: d.error });
    setStep(3);
    setMsg({ ok: true, text: `Account created. Login with mobile number ${d.login} and your new password.` });
  }
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="card w-full max-w-sm space-y-4 p-6">
        <BrandBlock dark={false} />
        <h1 className="text-lg font-bold">Staff sign-up with OTP</h1>
        <p className="text-xs text-slate-500">Use the mobile number saved in your staff record. The OTP comes on WhatsApp.</p>
        {step === 1 && (
          <form onSubmit={request} className="space-y-3">
            <input className="input" inputMode="numeric" placeholder="10 digit mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} required />
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? "Sending..." : "Send OTP"}
            </button>
          </form>
        )}
        {step === 2 && (
          <form onSubmit={verify} className="space-y-3">
            <input className="input" inputMode="numeric" maxLength={6} placeholder="6 digit OTP" value={code} onChange={(e) => setCode(e.target.value)} required />
            <input className="input" type="password" autoComplete="new-password" placeholder="New password (8+ chars, letters and numbers)" value={p1} onChange={(e) => setP1(e.target.value)} required />
            <input className="input" type="password" autoComplete="new-password" placeholder="Repeat password" value={p2} onChange={(e) => setP2(e.target.value)} required />
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? "Checking..." : "Create account"}
            </button>
          </form>
        )}
        {msg && <p className={msg.ok ? "text-sm text-emerald-700" : "text-sm text-red-600"}>{msg.text}</p>}
        <Link href="/login" className="block text-center text-sm text-navy-600 hover:underline dark:text-gold-400">
          Back to login
        </Link>
      </div>
    </div>
  );
}

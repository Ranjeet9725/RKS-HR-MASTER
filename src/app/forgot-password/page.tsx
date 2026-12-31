"use client";
import { useState } from "react";
import Link from "next/link";
import { BrandBlock } from "@/components/Brand";

export default function ForgotPage() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch("/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
    const d = await r.json();
    setMsg(d.message || d.error);
  }
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="card w-full max-w-sm space-y-4 p-6">
        <BrandBlock dark={false} />
        <h1 className="text-lg font-bold">Forgot password</h1>
        {msg ? (
          <p className="text-sm text-emerald-700 dark:text-emerald-400">{msg}</p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input className="input" type="email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <button className="btn-primary w-full">Request reset</button>
          </form>
        )}
        <Link href="/login" className="block text-center text-sm text-navy-600 hover:underline dark:text-gold-400">
          Back to login
        </Link>
      </div>
    </div>
  );
}

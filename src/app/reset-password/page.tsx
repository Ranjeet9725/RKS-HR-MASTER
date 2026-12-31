"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { BrandBlock } from "@/components/Brand";

function ResetForm() {
  const token = useSearchParams().get("token") || "";
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (p1 !== p2) return setErr("Passwords do not match");
    const r = await fetch("/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password: p1 }) });
    const d = await r.json();
    if (!r.ok) return setErr(d.error);
    setDone(true);
  }
  if (done)
    return (
      <p className="text-sm text-emerald-700">
        Password changed. <Link className="underline" href="/login">Login now</Link>
      </p>
    );
  return (
    <form onSubmit={submit} className="space-y-3">
      <input className="input" type="password" placeholder="New password (min 8, letters + numbers)" value={p1} onChange={(e) => setP1(e.target.value)} required />
      <input className="input" type="password" placeholder="Repeat new password" value={p2} onChange={(e) => setP2(e.target.value)} required />
      {err && <p className="text-sm text-red-600">{err}</p>}
      <button className="btn-primary w-full">Set password</button>
    </form>
  );
}

export default function ResetPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="card w-full max-w-sm space-y-4 p-6">
        <BrandBlock dark={false} />
        <h1 className="text-lg font-bold">Set a new password</h1>
        <Suspense>
          <ResetForm />
        </Suspense>
      </div>
    </div>
  );
}

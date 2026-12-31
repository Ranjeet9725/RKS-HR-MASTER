"use client";
import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { toast } from "@/components/ui";

export default function BackupPage() {
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ safety: string; counts: Record<string, number> } | null>(null);
  async function restore(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("confirm", confirm);
      const r = await fetch("/api/backup", { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Restore failed");
      setResult(j);
      toast("Restore complete");
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="page-title">Backup / Restore</h1>
      <div className="card space-y-2 p-4">
        <h2 className="font-bold">Download backup</h2>
        <p className="text-sm text-slate-500">One JSON file with all companies, staff, attendance, leave, salary, ledger, letters and documents. Keep it in a safe place (pen drive / Google Drive). Take one every day or before big changes.</p>
        <a className="btn-primary inline-flex" href="/api/backup">
          <Download size={16} /> Download full backup
        </a>
      </div>
      <form onSubmit={restore} className="card space-y-3 border-red-300 p-4">
        <h2 className="font-bold text-red-700">Restore from backup</h2>
        <p className="text-sm">This <b>replaces all current data</b> with the backup file. A safety copy of the current data is saved first in the project&apos;s <code>backups</code> folder.</p>
        <input type="file" accept=".json,application/json" className="input" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <input className="input" placeholder="Type RESTORE to confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <button className="btn-danger inline-flex" disabled={busy || !file || confirm !== "RESTORE"}>
          <Upload size={16} /> {busy ? "Restoring..." : "Restore"}
        </button>
        {result && (
          <div className="rounded bg-green-50 p-2 text-sm dark:bg-navy-800">
            Restored. Safety copy: <code>{result.safety}</code>
            <div className="text-xs">{Object.entries(result.counts).filter(([, n]) => n).map(([k, n]) => `${k}: ${n}`).join(", ")}</div>
            <div className="mt-1">Please log out and log in again.</div>
          </div>
        )}
      </form>
    </div>
  );
}

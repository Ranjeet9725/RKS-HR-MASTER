"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { X, Loader2, FileDown, FileSpreadsheet, FileText, Printer } from "lucide-react";
import clsx from "clsx";

// ---------- fetch helpers ----------
export async function apiFetch<T = unknown>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method || (opts.body !== undefined ? "POST" : "GET"),
    headers: opts.body !== undefined && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : undefined,
    body: opts.body === undefined ? undefined : opts.body instanceof FormData ? opts.body : JSON.stringify(opts.body),
  });
  if (res.status === 401 && typeof window !== "undefined") {
    window.location.href = "/login";
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

export function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    setError(null);
    try {
      setData(await apiFetch<T>(url));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, loading, reload: load, setData };
}

// ---------- toast ----------
type ToastMsg = { id: number; text: string; kind: "ok" | "err" };
const listeners = new Set<(t: ToastMsg) => void>();
export function toast(text: string, kind: "ok" | "err" = "ok") {
  const t = { id: Date.now() + Math.random(), text, kind };
  listeners.forEach((l) => l(t));
}
export function Toaster() {
  const [items, setItems] = useState<ToastMsg[]>([]);
  useEffect(() => {
    const l = (t: ToastMsg) => {
      setItems((s) => [...s, t]);
      setTimeout(() => setItems((s) => s.filter((x) => x.id !== t.id)), t.kind === "err" ? 7000 : 3500);
    };
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return (
    <div className="no-print fixed right-4 bottom-4 z-[100] flex flex-col gap-2">
      {items.map((t) => (
        <div key={t.id} className={clsx("max-w-sm rounded-lg px-4 py-3 text-sm text-white shadow-lg", t.kind === "ok" ? "bg-emerald-600" : "bg-red-600")}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ---------- modal ----------
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-12" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={clsx("card w-full p-0", wide ? "max-w-4xl" : "max-w-lg")}>
        <div className="flex items-center justify-between rounded-t-xl border-b border-gold-500/40 bg-navy-800 px-4 py-3 text-white">
          <h3 className="font-semibold">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-navy-600">
            <X size={18} />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function Spinner({ text = "Loading..." }: { text?: string }) {
  return (
    <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
      <Loader2 className="animate-spin" size={16} /> {text}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="p-8 text-center text-sm text-slate-500">{text}</div>;
}

export function ErrorBox({ text }: { text: string | null }) {
  if (!text) return null;
  return <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">{text}</div>;
}

const BADGE: Record<string, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300",
  PAID: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300",
  APPROVED: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300",
  PRESENT: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300",
  PARTIAL: "bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300",
  PENDING: "bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300",
  HALF_DAY: "bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300",
  UNPAID: "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300",
  REJECTED: "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300",
  ABSENT: "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300",
  LEFT: "bg-slate-200 text-slate-600 dark:bg-navy-700 dark:text-slate-300",
  INACTIVE: "bg-slate-200 text-slate-600 dark:bg-navy-700 dark:text-slate-300",
  CANCELLED: "bg-slate-200 text-slate-600 dark:bg-navy-700 dark:text-slate-300",
};
export function Badge({ v, label }: { v: string; label?: string }) {
  return <span className={clsx("badge", BADGE[v] || "bg-navy-100 text-navy-700 dark:bg-navy-700 dark:text-navy-100")}>{label ?? v.replace(/_/g, " ")}</span>;
}

/** PDF / Excel / CSV download buttons + Print. Ctrl+E clicks the element marked data-hotkey-export. */
export function ExportButtons({ url, print = true }: { url: string; print?: boolean }) {
  const sep = url.includes("?") ? "&" : "?";
  return (
    <div className="no-print flex flex-wrap gap-1.5">
      <a className="btn-outline btn-sm" href={`${url}${sep}format=pdf`} target="_blank" rel="noreferrer">
        <FileText size={14} /> PDF
      </a>
      <a className="btn-outline btn-sm" href={`${url}${sep}format=xlsx`} data-hotkey-export>
        <FileSpreadsheet size={14} /> Excel
      </a>
      <a className="btn-outline btn-sm" href={`${url}${sep}format=csv`}>
        <FileDown size={14} /> CSV
      </a>
      {print && (
        <button className="btn-outline btn-sm" onClick={() => window.print()}>
          <Printer size={14} /> Print
        </button>
      )}
    </div>
  );
}

/** Small form-state hook */
export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [v, setV] = useState<T>(initial);
  const set = (k: keyof T) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const t = e.target as HTMLInputElement;
    setV((s) => ({ ...s, [k]: t.type === "checkbox" ? t.checked : t.value }));
  };
  return { v, setV, set };
}

export function useDebounced<T>(value: T, ms = 300) {
  const [d, setD] = useState(value);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setD(value), ms);
    return () => {
      if (t.current) clearTimeout(t.current);
    };
  }, [value, ms]);
  return d;
}

export const fmtMoney = (n: unknown) =>
  "₹" + Number(n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtDate = (s: unknown) => {
  if (!s) return "";
  const x = String(s).slice(0, 10).split("-");
  return x.length === 3 ? `${x[2]}-${x[1]}-${x[0]}` : String(s);
};
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

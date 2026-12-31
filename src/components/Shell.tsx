"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import {
  LayoutDashboard, Users, CalendarCheck, CalendarDays, Wallet, HandCoins, BookOpen, BarChart3, Sheet, Settings,
  UserCog, Building2, History, DatabaseBackup, FileCode2, Send, Plug, FileSignature, Clock, ClipboardList, MessageCircle, Search, Bell, Sun, Moon, LogOut, Menu, KeyRound, Keyboard,
} from "lucide-react";
import { BrandMark } from "./Brand";
import { Toaster, apiFetch, toast, useDebounced, Modal } from "./ui";
import { ROLE_LABEL, RoleName } from "@/lib/permissions";

type NavItem = { href: string; label: string; icon: React.ElementType; perm?: string | string[]; superOnly?: boolean };
const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, perm: "dashboard.view" },
  { href: "/staff", label: "Staff Master", icon: Users, perm: "staff.view" },
  { href: "/shifts", label: "Shifts / Groups", icon: Clock, perm: "staff.view" },
  { href: "/attendance", label: "Attendance", icon: CalendarCheck, perm: "attendance.view" },
  { href: "/leave", label: "Leave", icon: CalendarDays, perm: "leave.view" },
  { href: "/salary-sheet", label: "Salary Sheet Entries", icon: ClipboardList, perm: "payroll.view" },
  { href: "/payroll", label: "Payroll", icon: Wallet, perm: "payroll.view" },
  { href: "/advances", label: "Advance / Loan", icon: HandCoins, perm: ["advance.edit", "payroll.view"] },
  { href: "/ledger", label: "Staff Ledger", icon: BookOpen, perm: "ledger.view" },
  { href: "/reports", label: "Reports", icon: BarChart3, perm: "reports.view" },
  { href: "/tally", label: "Tally Vouchers", icon: FileCode2, perm: "tally.view" },
  { href: "/chat", label: "Staff Chat", icon: MessageCircle, perm: "chat.reply" },
  { href: "/letters", label: "HR Letters & Forms", icon: FileSignature, perm: "letters.manage" },
  { href: "/documents", label: "Documents / WhatsApp", icon: Send, perm: "documents.send" },
  { href: "/sheets", label: "Google Sheets", icon: Sheet, perm: "sheets.sync" },
  { href: "/integrations", label: "Integrations", icon: Plug, perm: "integrations.edit" },
  { href: "/settings", label: "Settings", icon: Settings, perm: "settings.edit" },
  { href: "/users", label: "Users & Roles", icon: UserCog, perm: "users.manage" },
  { href: "/companies", label: "Companies", icon: Building2, superOnly: true },
  { href: "/audit", label: "Activity Log", icon: History, perm: "audit.view" },
  { href: "/backup", label: "Backup / Restore", icon: DatabaseBackup, perm: "backup.manage" },
];

const ALT_NAV: Record<string, string> = { d: "/dashboard", s: "/staff", a: "/attendance", l: "/leave", p: "/payroll", r: "/reports", t: "/tally", w: "/documents", b: "/backup", f: "/letters", h: "/shifts", c: "/chat" };

interface ShellProps {
  user: { name: string; email: string; role: string; perms: string[] };
  company: { id: string; name: string; code: string; logo: string | null; address: string | null; phone: string | null };
  companies: { id: string; name: string; code: string }[];
  children: React.ReactNode;
}

export function Shell({ user, company, companies, children }: ShellProps) {
  const path = usePathname();
  const router = useRouter();
  const [dark, setDark] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const can = (p?: string | string[]) => !p || (Array.isArray(p) ? p.some((x) => user.perms.includes(x)) : user.perms.includes(p));
  const nav = NAV.filter((n) => (n.superOnly ? user.role === "SUPER_ADMIN" : can(n.perm)));

  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const toggleTheme = () => {
    const d = !dark;
    setDark(d);
    document.documentElement.classList.toggle("dark", d);
    localStorage.setItem("rks-theme", d ? "dark" : "light");
  };

  // ---- keyboard shortcuts ----
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "k") {
        e.preventDefault();
        setPalette(true);
      } else if ((e.ctrlKey || e.metaKey) && k === "n") {
        e.preventDefault();
        const el = document.querySelector<HTMLElement>("[data-hotkey-new]");
        if (el) el.click();
        else router.push("/staff?new=1");
      } else if ((e.ctrlKey || e.metaKey) && k === "s") {
        e.preventDefault();
        const forms = Array.from(document.querySelectorAll<HTMLFormElement>("form[data-hotkey-save]"));
        const f = forms[forms.length - 1];
        if (f) f.requestSubmit();
        else toast("Nothing to save on this screen", "err");
      } else if ((e.ctrlKey || e.metaKey) && k === "p") {
        e.preventDefault();
        window.print();
      } else if ((e.ctrlKey || e.metaKey) && k === "e") {
        e.preventDefault();
        const el = document.querySelector<HTMLElement>("[data-hotkey-export]");
        if (el) el.click();
        else toast("No export on this screen", "err");
      } else if (e.altKey && !e.ctrlKey && ALT_NAV[k]) {
        e.preventDefault();
        router.push(ALT_NAV[k]);
      } else if (e.key === "?" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        setHelp(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [router]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }
  async function switchCompany(id: string) {
    await apiFetch("/api/auth/me", { body: { action: "switch-company", companyId: id } });
    window.location.href = "/dashboard";
  }

  return (
    <div className="flex min-h-screen">
      <aside
        className={clsx(
          "no-print fixed inset-y-0 left-0 z-40 w-60 transform bg-navy-900 text-navy-100 transition md:static md:translate-x-0",
          mobileNav ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center gap-2 border-b border-navy-700 px-4 py-4">
          <BrandMark size={36} logo={company.logo} />
          <div className="leading-tight">
            <div className="text-sm font-extrabold text-white">
              RKS <span className="text-gold-400">HR MASTER</span>
            </div>
            <div className="text-[9px] tracking-widest text-gold-300">SMART MANAGEMENT. COMPLETE CONTROL.</div>
          </div>
        </div>
        <nav className="space-y-0.5 overflow-y-auto p-2" style={{ maxHeight: "calc(100vh - 72px)" }}>
          {nav.map((n) => {
            const active = path === n.href || path.startsWith(n.href + "/");
            return (
              <Link
                key={n.href}
                href={n.href}
                onClick={() => setMobileNav(false)}
                className={clsx(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm",
                  active ? "bg-gold-500 font-semibold text-navy-950" : "hover:bg-navy-800 hover:text-white",
                )}
              >
                <n.icon size={17} /> {n.label}
              </Link>
            );
          })}
        </nav>
      </aside>
      {mobileNav && <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMobileNav(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center gap-2 border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur dark:border-navy-800 dark:bg-navy-900/90">
          <button className="btn-outline btn-sm md:hidden" onClick={() => setMobileNav(true)} aria-label="Menu">
            <Menu size={16} />
          </button>
          {companies.length > 1 ? (
            <select className="input max-w-[220px] py-1.5" value={company.id} onChange={(e) => switchCompany(e.target.value)} title="Active company">
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="truncate text-sm font-semibold text-navy-800 dark:text-gold-300">{company.name}</div>
          )}
          <button onClick={() => setPalette(true)} className="ml-auto flex w-full max-w-xs items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-50 dark:border-navy-600 dark:hover:bg-navy-800">
            <Search size={15} /> Search staff, pages...
            <kbd className="ml-auto rounded border px-1 text-[10px] dark:border-navy-600">Ctrl K</kbd>
          </button>
          <NotificationBell />
          <button className="btn-outline btn-sm" onClick={() => setHelp(true)} title="Keyboard shortcuts (?)">
            <Keyboard size={16} />
          </button>
          <button className="btn-outline btn-sm" onClick={toggleTheme} title="Dark / light mode">
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <div className="hidden text-right leading-tight sm:block">
            <div className="text-xs font-semibold">{user.name}</div>
            <div className="text-[10px] text-slate-500">{ROLE_LABEL[user.role as RoleName]}</div>
          </div>
          <Link href="/account" className="btn-outline btn-sm" title="My account / change password">
            <KeyRound size={16} />
          </Link>
          <button className="btn-outline btn-sm" onClick={logout} title="Logout">
            <LogOut size={16} />
          </button>
        </header>
        <main className="min-w-0 flex-1 p-4 md:p-6">
          <div className="mb-4 hidden items-center gap-3 border-b-2 border-gold-500 pb-2 print:flex">
            <BrandMark size={44} logo={company.logo} />
            <div>
              <div className="text-lg font-bold">{company.name}</div>
              {company.address && <div className="text-xs">{company.address}</div>}
              {company.phone && <div className="text-xs">Phone: {company.phone}</div>}
            </div>
          </div>
          {children}
        </main>
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} nav={nav} />}
      <Modal open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts">
        <table className="w-full text-sm">
          <tbody>
            {[
              ["Ctrl + K", "Global search"],
              ["Ctrl + N", "New entry on this screen (staff by default)"],
              ["Ctrl + S", "Save the open form"],
              ["Ctrl + P", "Print this screen"],
              ["Ctrl + E", "Export to Excel"],
              ["Alt + D", "Dashboard"],
              ["Alt + S", "Staff Master"],
              ["Alt + A", "Attendance"],
              ["Alt + L", "Leave"],
              ["Alt + P", "Payroll"],
              ["Alt + R", "Reports"],
              ["Alt + T", "Tally vouchers"],
              ["Alt + W", "Documents / WhatsApp"],
              ["Alt + B", "Backup / database"],
              ["Alt + F", "HR letters & forms"],
              ["Alt + H", "Shifts / groups / contractors"],
              ["Alt + C", "Staff chat"],
              ["?", "Show this help"],
            ].map(([k, d]) => (
              <tr key={k} className="border-b border-slate-100 dark:border-navy-800">
                <td className="py-1.5 pr-4">
                  <kbd className="rounded border px-1.5 py-0.5 text-xs dark:border-navy-600">{k}</kbd>
                </td>
                <td>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Modal>
      <Toaster />
    </div>
  );
}

function CommandPalette({ onClose, nav }: { onClose: () => void; nav: NavItem[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 200);
  const [staff, setStaff] = useState<{ id: string; staffCode: string; name: string; designation: string | null }[]>([]);
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    if (dq.trim().length < 2) return setStaff([]);
    apiFetch<{ staff: typeof staff }>(`/api/search?q=${encodeURIComponent(dq)}`)
      .then((r) => setStaff(r.staff))
      .catch(() => setStaff([]));
  }, [dq]);
  const pages = nav.filter((n) => n.label.toLowerCase().includes(q.toLowerCase()));
  const items = [
    ...staff.map((s) => ({ key: s.id, label: `${s.name} (${s.staffCode})`, sub: s.designation || "Staff", href: `/staff/${s.id}` })),
    ...pages.map((p) => ({ key: p.href, label: p.label, sub: "Page", href: p.href })),
  ];
  const go = useCallback(
    (href: string) => {
      onClose();
      router.push(href);
    },
    [onClose, router],
  );
  return (
    <div className="no-print fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-24" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-xl overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-200 px-3 dark:border-navy-700">
          <Search size={18} className="text-slate-400" />
          <input
            ref={inputRef}
            className="w-full bg-transparent py-3 text-sm outline-none"
            placeholder="Type staff name, code, phone or a page..."
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") setIdx((i) => Math.min(i + 1, items.length - 1));
              if (e.key === "ArrowUp") setIdx((i) => Math.max(i - 1, 0));
              if (e.key === "Enter" && items[idx]) go(items[idx].href);
            }}
          />
        </div>
        <ul className="max-h-80 overflow-y-auto">
          {items.length === 0 && <li className="p-4 text-sm text-slate-500">No matches</li>}
          {items.map((it, i) => (
            <li key={it.key}>
              <button
                onMouseEnter={() => setIdx(i)}
                onClick={() => go(it.href)}
                className={clsx("flex w-full items-center justify-between px-4 py-2 text-left text-sm", i === idx && "bg-gold-100 dark:bg-navy-700")}
              >
                <span>{it.label}</span>
                <span className="text-xs text-slate-500">{it.sub}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ unread: number; items: { id: string; title: string; body: string | null; link: string | null; read: boolean; createdAt: string }[] }>({ unread: 0, items: [] });
  const load = useCallback(() => {
    apiFetch<typeof data>("/api/notifications").then(setData).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);
  async function markAll() {
    await apiFetch("/api/notifications", { body: { action: "read-all" } });
    load();
  }
  return (
    <div className="relative">
      <button className="btn-outline btn-sm relative" onClick={() => setOpen(!open)} title="Notifications">
        <Bell size={16} />
        {data.unread > 0 && <span className="absolute -top-1 -right-1 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{data.unread}</span>}
      </button>
      {open && (
        <div className="card absolute right-0 z-50 mt-2 w-80 overflow-hidden">
          <div className="flex items-center justify-between border-b px-3 py-2 text-sm font-semibold dark:border-navy-700">
            Notifications
            {data.unread > 0 && (
              <button className="text-xs text-navy-600 hover:underline dark:text-gold-400" onClick={markAll}>
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {data.items.length === 0 && <li className="p-4 text-sm text-slate-500">No notifications</li>}
            {data.items.map((n) => (
              <li key={n.id} className={clsx("border-b px-3 py-2 text-sm dark:border-navy-800", !n.read && "bg-gold-100/50 dark:bg-navy-800")}>
                {n.link ? (
                  <Link href={n.link} onClick={() => setOpen(false)} className="font-medium hover:underline">
                    {n.title}
                  </Link>
                ) : (
                  <div className="font-medium">{n.title}</div>
                )}
                {n.body && <div className="text-xs text-slate-500">{n.body}</div>}
                <div className="text-[10px] text-slate-400">{new Date(n.createdAt).toLocaleString("en-IN")}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

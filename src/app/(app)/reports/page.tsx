"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { useApi, Spinner, ErrorBox, Empty, ExportButtons, Field, MONTHS, fmtDate } from "@/components/ui";
import { StaffSelect } from "@/components/StaffSelect";
import { usePerms } from "@/components/usePerms";

const REPORTS: { key: string; title: string; filters: string[]; perm: string; statuses?: string[] }[] = [
  { key: "staff", title: "Staff Register", filters: ["departmentId", "groupId", "contractorId", "status"], perm: "staff.view", statuses: ["ACTIVE", "INACTIVE", "LEFT"] },
  { key: "attendance-summary", title: "Monthly Attendance Summary", filters: ["month", "year", "departmentId", "groupId", "contractorId", "staffId"], perm: "attendance.view" },
  { key: "attendance-detail", title: "Attendance Detail", filters: ["from", "to", "departmentId", "groupId", "contractorId", "staffId", "status"], perm: "attendance.view", statuses: ["PRESENT", "ABSENT", "HALF_DAY", "WEEKLY_OFF", "HOLIDAY", "PAID_LEAVE", "UNPAID_LEAVE"] },
  { key: "leave", title: "Leave Register", filters: ["from", "to", "departmentId", "groupId", "contractorId", "staffId", "status"], perm: "leave.view", statuses: ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] },
  { key: "leave-balance", title: "Leave Balance", filters: ["year", "departmentId", "groupId", "contractorId", "staffId"], perm: "leave.view" },
  { key: "salary-sheet", title: "Salary Sheet (full)", filters: ["month", "year", "departmentId", "groupId", "contractorId", "staffId"], perm: "payroll.view" },
  { key: "payroll", title: "Salary Register", filters: ["month", "year", "departmentId", "groupId", "contractorId", "staffId", "status"], perm: "payroll.view", statuses: ["UNPAID", "PARTIAL", "PAID"] },
  { key: "payments", title: "Salary Payments", filters: ["from", "to", "departmentId", "groupId", "contractorId", "staffId"], perm: "payroll.view" },
  { key: "advances", title: "Advance & Loan Register", filters: ["from", "to", "departmentId", "groupId", "contractorId", "staffId", "status"], perm: "payroll.view", statuses: ["ADVANCE", "LOAN"] },
  { key: "ledger", title: "Staff Ledger", filters: ["staffId", "from", "to"], perm: "ledger.view" },
];

type Col = { key: string; label: string; type?: string };
type Table = { title: string; subtitle?: string; columns: Col[]; rows: Record<string, unknown>[]; totals?: Record<string, unknown> };

function cell(v: unknown, type?: string) {
  if (v === null || v === undefined || v === "") return "";
  if (type === "money") return Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (type === "date") return fmtDate(v);
  return String(v);
}

export default function ReportsPage() {
  const perms = usePerms();
  const list = REPORTS.filter((r) => perms.has(r.perm));
  const [key, setKey] = useState("payroll");
  const def = list.find((r) => r.key === key) ?? list[0];
  const now = new Date();
  const [f, setF] = useState<Record<string, string>>({
    month: String(now.getMonth() + 1),
    year: String(now.getFullYear()),
    from: new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString("en-CA"),
    to: now.toLocaleDateString("en-CA"),
    departmentId: "",
    groupId: "",
    contractorId: "",
    staffId: "",
    status: "",
  });
  const depts = useApi<{ id: string; name: string }[]>("/api/departments");
  const masters = useApi<{ groups: { id: string; name: string }[]; contractors: { id: string; name: string }[] }>("/api/masters");
  const qs = useMemo(() => {
    if (!def) return "";
    const p = new URLSearchParams();
    for (const k of def.filters) if (f[k]) p.set(k, f[k]);
    return p.toString();
  }, [def, f]);
  const needsStaff = def?.key === "ledger" && !f.staffId;
  const { data, error, loading } = useApi<Table>(def && !needsStaff ? `/api/reports/${def.key}?${qs}` : null);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  if (!def) return <Empty text="You do not have access to any report." />;

  return (
    <div className="space-y-4">
      <h1 className="page-title">Reports</h1>
      <div className="grid gap-4 lg:grid-cols-[230px_1fr]">
        <div className="card no-print h-fit p-2">
          {list.map((r) => (
            <button key={r.key} onClick={() => { setKey(r.key); setF({ ...f, status: "" }); }} className={clsx("block w-full rounded-lg px-3 py-2 text-left text-sm", r.key === def.key ? "bg-gold-500 font-semibold text-navy-950" : "hover:bg-slate-100 dark:hover:bg-navy-800")}>
              {r.title}
            </button>
          ))}
        </div>
        <div className="min-w-0 space-y-3">
          <div className="card no-print flex flex-wrap items-end gap-2 p-3">
            {def.filters.includes("month") && (
              <Field label="Month">
                <select className="input" value={f.month} onChange={set("month")}>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {def.filters.includes("year") && (
              <Field label="Year">
                <input type="number" className="input w-24" value={f.year} onChange={set("year")} />
              </Field>
            )}
            {def.filters.includes("from") && (
              <Field label="From">
                <input type="date" className="input" value={f.from} onChange={set("from")} />
              </Field>
            )}
            {def.filters.includes("to") && (
              <Field label="To">
                <input type="date" className="input" value={f.to} onChange={set("to")} />
              </Field>
            )}
            {def.filters.includes("departmentId") && (
              <Field label="Department">
                <select className="input" value={f.departmentId} onChange={set("departmentId")}>
                  <option value="">All</option>
                  {depts.data?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {([["groupId", "Group", masters.data?.groups], ["contractorId", "Contractor", masters.data?.contractors]] as const).map(([k, label, opts]) =>
              def.filters.includes(k) ? (
                <Field key={k} label={label}>
                  <select className="input" value={f[k]} onChange={set(k)}>
                    <option value="">All</option>
                    {opts?.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null,
            )}
            {def.filters.includes("staffId") && (
              <Field label={def.key === "ledger" ? "Staff (required)" : "Staff"}>
                <StaffSelect value={f.staffId} all placeholder="All staff" onChange={(id) => setF({ ...f, staffId: id })} />
              </Field>
            )}
            {def.filters.includes("status") && def.statuses && (
              <Field label={def.key === "advances" ? "Type" : "Status"}>
                <select className="input" value={f.status} onChange={set("status")}>
                  <option value="">All</option>
                  {def.statuses.map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="ml-auto">{!needsStaff && <ExportButtons url={`/api/reports/${def.key}?${qs}`} />}</div>
          </div>
          <ErrorBox text={error} />
          <div className="card print-area overflow-x-auto">
            {needsStaff ? (
              <Empty text="Select a staff for the ledger." />
            ) : loading || !data ? (
              <Spinner />
            ) : (
              <>
                <div className="border-b px-3 py-2 dark:border-navy-700">
                  <div className="font-bold text-navy-800 dark:text-gold-300">{data.title}</div>
                  {data.subtitle && <div className="text-xs text-slate-500">{data.subtitle}</div>}
                </div>
                {data.rows.length === 0 ? (
                  <Empty text="No records for these filters." />
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        {data.columns.map((c) => (
                          <th key={c.key} className={c.type === "money" || c.type === "number" ? "text-right" : ""}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((r, i) => (
                        <tr key={i}>
                          {data.columns.map((c) => (
                            <td key={c.key} className={c.type === "money" || c.type === "number" ? "text-right" : ""}>
                              {cell(r[c.key], c.type)}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {data.totals && (
                        <tr className="bg-gold-100/60 font-bold dark:bg-navy-800">
                          {data.columns.map((c) => (
                            <td key={c.key} className={c.type === "money" || c.type === "number" ? "text-right" : ""}>
                              {cell(data.totals![c.key], c.type)}
                            </td>
                          ))}
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";
import Link from "next/link";
import { Users, UserCheck, UserX, CalendarClock, Wallet, HandCoins } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid, PieChart, Pie, Cell } from "recharts";
import { useApi, Spinner, ErrorBox, fmtMoney, fmtDate } from "@/components/ui";

type Dash = {
  today: string;
  month: string;
  kpi: Record<string, number>;
  payrollTrend: { month: string; gross: number; net: number; paid: number }[];
  deptHeadcount: { name: string; value: number }[];
  attendance14: Record<string, number | string>[];
  pendingLeaveList: { id: string; name: string; type: string; from: string; to: string; days: number }[];
};
const PIE = ["#182d63", "#c9a033", "#4f6bb8", "#7e5f19", "#7f95d2", "#e9c869", "#0a1736"];

function Kpi({ icon: Icon, label, value, sub, href }: { icon: React.ElementType; label: string; value: string | number; sub?: string; href?: string }) {
  const body = (
    <div className="card flex items-center gap-3 p-4 transition hover:shadow-md">
      <div className="rounded-lg bg-navy-800 p-2.5 text-gold-400">
        <Icon size={20} />
      </div>
      <div className="min-w-0">
        <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</div>
        <div className="truncate text-xl font-bold text-navy-800 dark:text-white">{value}</div>
        {sub && <div className="text-xs text-slate-500">{sub}</div>}
      </div>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export default function Dashboard() {
  const { data, error } = useApi<Dash>("/api/dashboard");
  if (error) return <ErrorBox text={error} />;
  if (!data) return <Spinner />;
  const k = data.kpi;
  const money = (v: number) => "₹" + (v >= 100000 ? (v / 100000).toFixed(2) + "L" : v.toLocaleString("en-IN"));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="page-title">Dashboard</h1>
        <div className="text-sm text-slate-500">Today: {fmtDate(data.today)}</div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi icon={Users} label="Active staff" value={k.activeStaff} sub={`${k.totalStaff} total in master`} href="/staff" />
        <Kpi icon={UserCheck} label="Present today" value={k.presentToday} sub={`${k.onLeaveToday} on leave, ${k.unmarkedToday} not marked`} href="/attendance" />
        <Kpi icon={UserX} label="Absent today" value={k.absentToday} href="/attendance" />
        <Kpi icon={CalendarClock} label="Pending leave requests" value={k.pendingLeaves} href="/leave" />
        <Kpi icon={Wallet} label={`Salary ${data.month}`} value={k.monthSlips ? fmtMoney(k.monthNet) : "Not generated"} sub={k.monthSlips ? `Paid ${fmtMoney(k.monthPaid)}, due ${fmtMoney(k.monthDue)}` : "Generate from Payroll"} href="/payroll" />
        <Kpi icon={HandCoins} label="Advance + loan outstanding" value={fmtMoney(k.advanceOutstanding)} href="/advances" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-bold text-navy-700 dark:text-gold-300">Payroll - last 6 months</h3>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={data.payrollTrend}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="month" fontSize={12} />
                <YAxis fontSize={11} tickFormatter={money} width={60} />
                <Tooltip formatter={(v) => fmtMoney(v)} />
                <Legend />
                <Bar dataKey="gross" name="Gross" fill="#7f95d2" />
                <Bar dataKey="net" name="Net" fill="#182d63" />
                <Bar dataKey="paid" name="Paid" fill="#c9a033" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-bold text-navy-700 dark:text-gold-300">Attendance - last 14 days</h3>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={data.attendance14}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="day" fontSize={11} />
                <YAxis fontSize={11} allowDecimals={false} width={30} />
                <Tooltip />
                <Legend />
                <Bar dataKey="present" stackId="a" name="Present" fill="#182d63" />
                <Bar dataKey="half" stackId="a" name="Half day" fill="#7f95d2" />
                <Bar dataKey="leave" stackId="a" name="Paid leave" fill="#c9a033" />
                <Bar dataKey="absent" stackId="a" name="Absent" fill="#dc2626" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-bold text-navy-700 dark:text-gold-300">Active staff by department</h3>
          <div className="h-64">
            {data.deptHeadcount.length ? (
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={data.deptHeadcount} dataKey="value" nameKey="name" outerRadius={90} label>
                    {data.deptHeadcount.map((_, i) => (
                      <Cell key={i} fill={PIE[i % PIE.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-sm text-slate-500">No active staff yet.</p>
            )}
          </div>
        </div>
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-bold text-navy-700 dark:text-gold-300">Pending leave requests</h3>
          {data.pendingLeaveList.length === 0 ? (
            <p className="text-sm text-slate-500">No pending requests.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Staff</th>
                  <th>Type</th>
                  <th>From</th>
                  <th>To</th>
                  <th className="text-right">Days</th>
                </tr>
              </thead>
              <tbody>
                {data.pendingLeaveList.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <Link className="hover:underline" href="/leave">
                        {l.name}
                      </Link>
                    </td>
                    <td>{l.type}</td>
                    <td>{fmtDate(l.from)}</td>
                    <td>{fmtDate(l.to)}</td>
                    <td className="text-right">{l.days}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

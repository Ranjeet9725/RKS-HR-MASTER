"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Upload } from "lucide-react";
import { useApi, Badge, Spinner, Empty, ErrorBox, ExportButtons, Modal, useDebounced, apiFetch, toast, fmtMoney, fmtDate } from "@/components/ui";
import { StaffForm, Dept } from "@/components/StaffForm";
import { usePerms } from "@/components/usePerms";

type Row = { id: string; staffCode: string; name: string; designation: string | null; phone: string | null; aadhaar: string | null; status: string; salaryType: string; basicSalary: string; joiningDate: string; department: { name: string } | null };

function StaffList() {
  const sp = useSearchParams();
  const router = useRouter();
  const perms = usePerms();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("ACTIVE");
  const [dept, setDept] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const qs = new URLSearchParams({ q: dq, status, departmentId: dept, page: String(page) }).toString();
  const { data, error, loading, reload } = useApi<{ total: number; size: number; rows: Row[] }>(`/api/staff?${qs}`);
  const depts = useApi<Dept[]>("/api/departments");
  const [showNew, setShowNew] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const wantNew = sp.get("new") === "1" && perms.has("staff.edit");
  useEffect(() => {
    if (wantNew) {
      setShowNew(true);
      router.replace("/staff");
    }
  }, [wantNew, router]);
  useEffect(() => setPage(1), [dq, status, dept]);
  const exportQs = new URLSearchParams({ q: dq, status, departmentId: dept }).toString();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-auto">Staff Master</h1>
        {perms.has("staff.import") && (
          <button className="btn-outline" onClick={() => setShowImport(true)}>
            <Upload size={16} /> Bulk import
          </button>
        )}
        {perms.has("staff.edit") && (
          <button className="btn-primary" data-hotkey-new onClick={() => setShowNew(true)}>
            <Plus size={16} /> New staff (Ctrl+N)
          </button>
        )}
      </div>
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <input className="input max-w-xs" placeholder="Search name, ID, phone, designation" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input max-w-[160px]" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All status</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="LEFT">Left</option>
        </select>
        <select className="input max-w-[200px]" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">All departments</option>
          {depts.data?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <div className="ml-auto">
          <ExportButtons url={`/api/reports/staff?${exportQs}`} />
        </div>
      </div>
      <ErrorBox text={error} />
      <div className="card print-area overflow-x-auto">
        {loading && !data ? (
          <Spinner />
        ) : !data?.rows.length ? (
          <Empty text="No staff found. Add staff with the New staff button or Bulk import." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Staff ID</th>
                <th>Name</th>
                <th>Department</th>
                <th>Designation</th>
                <th>Phone</th>
                <th>Aadhaar</th>
                <th>Joining</th>
                <th className="text-right">Basic / Rate</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((s) => (
                <tr key={s.id} className="cursor-pointer" onClick={() => router.push(`/staff/${s.id}`)}>
                  <td className="font-mono text-xs">{s.staffCode}</td>
                  <td className="font-medium">
                    <Link href={`/staff/${s.id}`} className="hover:underline">
                      {s.name}
                    </Link>
                  </td>
                  <td>{s.department?.name}</td>
                  <td>{s.designation}</td>
                  <td>{s.phone}</td>
                  <td className="font-mono text-xs">{s.aadhaar}</td>
                  <td>{fmtDate(s.joiningDate)}</td>
                  <td className="text-right">
                    {fmtMoney(s.basicSalary)}
                    {s.salaryType === "DAILY" && <span className="text-xs text-slate-500"> /day</span>}
                  </td>
                  <td>
                    <Badge v={s.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && data.total > data.size && (
          <div className="no-print flex items-center justify-end gap-2 p-3 text-sm">
            <span>
              Page {page} of {Math.ceil(data.total / data.size)} ({data.total} staff)
            </span>
            <button className="btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Prev
            </button>
            <button className="btn-outline btn-sm" disabled={page >= Math.ceil(data.total / data.size)} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        )}
      </div>
      <Modal open={showNew} onClose={() => setShowNew(false)} title="New staff" wide>
        <StaffForm
          depts={depts.data || []}
          onSaved={(s) => {
            setShowNew(false);
            reload();
            router.push(`/staff/${s.id}`);
          }}
        />
      </Modal>
      <ImportModal open={showImport} onClose={() => setShowImport(false)} onDone={reload} />
    </div>
  );
}

function ImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<{ dryRun: boolean; created: number; failed: number; results: { row: number; name: string; ok: boolean; message: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(dry: boolean) {
    if (!file) return toast("Choose a file first", "err");
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await apiFetch<NonNullable<typeof res>>(`/api/staff/import${dry ? "?dryRun=1" : ""}`, { body: fd });
      setRes(r);
      if (!dry) {
        toast(`${r.created} staff imported${r.failed ? `, ${r.failed} failed` : ""}`);
        onDone();
      }
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Bulk import staff" wide>
      <div className="space-y-3 text-sm">
        <p>
          Upload a CSV or Excel (.xlsx) file. First row must be the header.{" "}
          <a className="font-semibold text-navy-600 underline dark:text-gold-400" href="/api/staff/import">
            Download template
          </a>
        </p>
        <input type="file" accept=".csv,.xlsx" onChange={(e) => { setFile(e.target.files?.[0] || null); setRes(null); }} />
        <div className="flex gap-2">
          <button className="btn-outline" disabled={busy || !file} onClick={() => run(true)}>
            Check file (preview)
          </button>
          <button className="btn-primary" disabled={busy || !file || !res?.dryRun || res.failed === res.results.length} onClick={() => run(false)}>
            Import valid rows
          </button>
        </div>
        {res && (
          <div className="max-h-72 overflow-y-auto rounded border dark:border-navy-700">
            <table className="table">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Name</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {res.results.map((r) => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>{r.name}</td>
                    <td className={r.ok ? "text-emerald-600" : "text-red-600"}>{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function StaffPage() {
  return (
    <Suspense>
      <StaffList />
    </Suspense>
  );
}

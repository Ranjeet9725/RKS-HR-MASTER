"use client";
import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Trash2, FileUp } from "lucide-react";
import { useApi, Spinner, ErrorBox, Badge, apiFetch, toast, fmtMoney, fmtDate } from "@/components/ui";
import { StaffForm, Dept, StaffRecord } from "@/components/StaffForm";
import { usePerms } from "@/components/usePerms";

type Doc = { id: string; name: string; docType: string; size: number; uploadedAt: string };
type Detail = StaffRecord & { staffCode: string; name: string; status: string; documents: Doc[]; outstanding: { advance: number; loan: number }; user: { email: string; active: boolean } | null };

export default function StaffDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const perms = usePerms();
  const { data, error, reload } = useApi<Detail>(`/api/staff/${id}`);
  const depts = useApi<Dept[]>("/api/departments");
  const [docType, setDocType] = useState("Aadhaar");
  const [uploading, setUploading] = useState(false);

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("docType", docType);
      await apiFetch(`/api/staff/${id}/documents`, { body: fd });
      toast("Document uploaded");
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setUploading(false);
    }
  }
  async function delDoc(docId: string) {
    if (!confirm("Delete this document?")) return;
    try {
      await apiFetch(`/api/staff/${id}/documents/${docId}`, { method: "DELETE" });
      reload();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  async function delStaff() {
    if (!confirm("Delete this staff permanently? (Only possible if there is no salary/advance history.)")) return;
    try {
      await apiFetch(`/api/staff/${id}`, { method: "DELETE" });
      toast("Staff deleted");
      router.push("/staff");
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }

  if (error) return <ErrorBox text={error} />;
  if (!data) return <Spinner />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/staff" className="btn-outline btn-sm">
          <ArrowLeft size={14} /> Back
        </Link>
        <h1 className="page-title">
          {data.name} <span className="font-mono text-sm text-slate-500">{data.staffCode}</span>
        </h1>
        <Badge v={data.status} />
        <div className="ml-auto flex gap-2">
          {perms.has("ledger.view") && (
            <Link className="btn-outline btn-sm" href={`/ledger?staffId=${id}`}>
              Ledger
            </Link>
          )}
          {perms.has("staff.edit") && (
            <button className="btn-outline btn-sm text-red-600" onClick={delStaff}>
              <Trash2 size={14} /> Delete
            </button>
          )}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card p-3 text-sm">
          <div className="label">Advance outstanding</div>
          <div className="text-lg font-bold">{fmtMoney(data.outstanding.advance)}</div>
        </div>
        <div className="card p-3 text-sm">
          <div className="label">Loan outstanding</div>
          <div className="text-lg font-bold">{fmtMoney(data.outstanding.loan)}</div>
        </div>
        <div className="card p-3 text-sm">
          <div className="label">Portal login</div>
          <div className="font-medium">{data.user ? `${data.user.email}${data.user.active ? "" : " (deactivated)"}` : "Not created (Users & Roles)"}</div>
        </div>
      </div>
      <div className="card p-4">
        <StaffForm key={String(data.updatedAt)} initial={data} depts={depts.data || []} canEdit={perms.has("staff.edit")} onSaved={() => reload()} />
      </div>
      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="mr-auto text-sm font-bold text-navy-700 dark:text-gold-300">Documents</h3>
          {perms.has("staff.edit") && (
            <>
              <select className="input max-w-[160px] py-1.5" value={docType} onChange={(e) => setDocType(e.target.value)}>
                {["Aadhaar", "PAN", "Photo", "Bank Passbook", "Resume", "Offer Letter", "Other"].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <label className="btn-primary btn-sm cursor-pointer">
                <FileUp size={14} /> {uploading ? "Uploading..." : "Upload (PDF/JPG/PNG, 5 MB)"}
                <input type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={upload} disabled={uploading} />
              </label>
            </>
          )}
        </div>
        {data.documents.length === 0 ? (
          <p className="text-sm text-slate-500">No documents uploaded.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Type</th>
                <th>File</th>
                <th>Size</th>
                <th>Uploaded</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.documents.map((d) => (
                <tr key={d.id}>
                  <td>{d.docType}</td>
                  <td>
                    <a className="text-navy-600 underline dark:text-gold-400" href={`/api/staff/${id}/documents/${d.id}`} target="_blank" rel="noreferrer">
                      {d.name}
                    </a>
                  </td>
                  <td>{(d.size / 1024).toFixed(0)} KB</td>
                  <td>{fmtDate(d.uploadedAt)}</td>
                  <td className="text-right">
                    {perms.has("staff.edit") && (
                      <button className="btn-outline btn-sm text-red-600" onClick={() => delDoc(d.id)}>
                        <Trash2 size={12} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

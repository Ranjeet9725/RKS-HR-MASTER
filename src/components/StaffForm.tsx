"use client";
import { useState } from "react";
import { Field, apiFetch, toast, ErrorBox, useApi } from "./ui";

type Opt = { id: string; name: string };

export type Dept = { id: string; name: string };
export type StaffRecord = Record<string, unknown> & { id?: string };

const d10 = (v: unknown) => (v ? String(v).slice(0, 10) : "");

export function StaffForm({ initial, depts, onSaved, canEdit = true }: { initial?: StaffRecord; depts: Dept[]; onSaved: (s: StaffRecord) => void; canEdit?: boolean }) {
  const init = initial || {};
  const [v, setV] = useState<Record<string, string>>(() => {
    const keys = ["name", "fatherName", "gender", "phone", "email", "address", "aadhaar", "pan", "bankName", "bankAccount", "ifsc", "uan", "esic", "departmentId", "designation", "status", "salaryType", "basicSalary", "hra", "conveyance", "otherAllowance", "otRatePerHour", "thumbNo", "payMode", "groupId", "contractorId", "shiftId"];
    const o: Record<string, string> = {};
    for (const k of keys) o[k] = init[k] === null || init[k] === undefined ? "" : String(init[k]);
    o.dob = d10(init.dob);
    o.joiningDate = d10(init.joiningDate) || new Date().toLocaleDateString("en-CA");
    o.leavingDate = d10(init.leavingDate);
    o.status ||= "ACTIVE";
    o.salaryType ||= "MONTHLY";
    o.payMode ||= "CASH";
    return o;
  });
  const masters = useApi<{ groups: Opt[]; contractors: Opt[]; shifts: Opt[] }>("/api/masters").data;
  const sel = (k: string, label: string, list: Opt[] | undefined, none = "-") => (
    <Field label={label}>
      <select className="input" value={v[k]} onChange={set(k)} disabled={!canEdit}>
        <option value="">{none}</option>
        {(list || []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </Field>
  );
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const inp = (k: string, label: string, type = "text", extra: Record<string, unknown> = {}) => (
    <Field label={label}>
      <input className="input" type={type} value={v[k]} onChange={set(k)} disabled={!canEdit} {...extra} />
    </Field>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setErr(null);
    try {
      const s = await apiFetch<StaffRecord>(init.id ? `/api/staff/${init.id}` : "/api/staff", { method: init.id ? "PUT" : "POST", body: v });
      toast(init.id ? "Staff updated" : `Staff created: ${s.staffCode}`);
      onSaved(s);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const fixed = v.salaryType === "MONTHLY" ? [v.basicSalary, v.hra, v.conveyance, v.otherAllowance].reduce((s, x) => s + (Number(x) || 0), 0) : null;

  return (
    <form onSubmit={submit} data-hotkey-save className="space-y-5">
      <ErrorBox text={err} />
      <section>
        <h3 className="mb-2 text-sm font-bold text-navy-700 dark:text-gold-300">Personal</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {inp("name", "Full name *", "text", { required: true })}
          {inp("fatherName", "Father's name")}
          <Field label="Gender">
            <select className="input" value={v.gender} onChange={set("gender")} disabled={!canEdit}>
              <option value="">-</option>
              <option>Male</option>
              <option>Female</option>
              <option>Other</option>
            </select>
          </Field>
          {inp("dob", "Date of birth", "date")}
          {inp("phone", "Phone")}
          {inp("email", "Email", "email")}
          {inp("aadhaar", "Aadhaar (12 digits)", "text", { inputMode: "numeric" })}
          {inp("pan", "PAN")}
          <Field label="Address" className="sm:col-span-2 lg:col-span-4">
            <textarea className="input" rows={2} value={v.address} onChange={set("address")} disabled={!canEdit} />
          </Field>
        </div>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-bold text-navy-700 dark:text-gold-300">Job</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Department">
            <select className="input" value={v.departmentId} onChange={set("departmentId")} disabled={!canEdit}>
              <option value="">-</option>
              {depts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          {inp("designation", "Designation")}
          {inp("joiningDate", "Joining date *", "date", { required: true })}
          {inp("leavingDate", "Leaving date", "date")}
          <Field label="Status">
            <select className="input" value={v.status} onChange={set("status")} disabled={!canEdit}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="LEFT">Left</option>
            </select>
          </Field>
          {inp("thumbNo", "Thumb / machine No.")}
          {sel("groupId", "Group", masters?.groups)}
          {sel("contractorId", "Contractor", masters?.contractors, "Company staff (no contractor)")}
          {sel("shiftId", "Shift / time-table", masters?.shifts, "From group / contractor / default")}
          {inp("uan", "UAN (PF)")}
          {inp("esic", "ESIC No.")}
        </div>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-bold text-navy-700 dark:text-gold-300">Salary</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Salary type">
            <select className="input" value={v.salaryType} onChange={set("salaryType")} disabled={!canEdit}>
              <option value="MONTHLY">Monthly</option>
              <option value="DAILY">Daily wage</option>
            </select>
          </Field>
          {inp("basicSalary", v.salaryType === "DAILY" ? "Daily rate (₹)" : "Monthly basic (₹)", "number", { min: 0, step: "0.01" })}
          {inp("hra", "HRA (₹ / month)", "number", { min: 0, step: "0.01" })}
          {inp("conveyance", "Conveyance (₹ / month)", "number", { min: 0, step: "0.01" })}
          {inp("otherAllowance", "Other allowance (₹ / month)", "number", { min: 0, step: "0.01" })}
          {inp("otRatePerHour", "OT rate / hour (0 = auto)", "number", { min: 0, step: "0.01" })}
          <Field label="Salary paid by">
            <select className="input" value={v.payMode} onChange={set("payMode")} disabled={!canEdit}>
              <option value="CASH">Cash</option>
              <option value="BANK">Bank</option>
            </select>
          </Field>
          {fixed !== null && (
            <div className="flex items-end text-sm">
              Monthly fixed: <b className="ml-1">₹{fixed.toLocaleString("en-IN")}</b>
            </div>
          )}
        </div>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-bold text-navy-700 dark:text-gold-300">Bank</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          {inp("bankName", "Bank name")}
          {inp("bankAccount", "Account number")}
          {inp("ifsc", "IFSC")}
        </div>
      </section>
      {canEdit && (
        <div className="flex justify-end gap-2">
          <button className="btn-primary" disabled={busy}>
            {busy ? "Saving..." : "Save (Ctrl+S)"}
          </button>
        </div>
      )}
    </form>
  );
}

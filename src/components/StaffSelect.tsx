"use client";
import { useApi } from "./ui";

type S = { id: string; staffCode: string; name: string; status: string };

/** Staff dropdown for the active company (includes inactive/left when all=true) */
export function StaffSelect({ value, onChange, all = false, placeholder = "Select staff", className = "input" }: { value: string; onChange: (id: string) => void; all?: boolean; placeholder?: string; className?: string }) {
  const { data } = useApi<{ rows: S[] }>(`/api/staff?size=500${all ? "" : "&status=ACTIVE"}`);
  return (
    <select className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {data?.rows.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name} ({s.staffCode}){s.status !== "ACTIVE" ? ` - ${s.status}` : ""}
        </option>
      ))}
    </select>
  );
}

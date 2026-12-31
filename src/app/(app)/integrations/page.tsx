"use client";
import { useEffect, useState } from "react";
import { useApi, Spinner, apiFetch, toast, Field } from "@/components/ui";

type Cfg = {
  tally: { url: string | null; companyName: string | null; liveEnabled: boolean; serverAllowsLive: boolean };
  ledgers: Record<string, string>;
  ledgerKeys: Record<string, { label: string; default: string }>;
  whatsapp: { enabled: boolean; live: boolean; adminNumbers: string | null; template: string | null; lang: string; configured: boolean };
  otp: { enabled: boolean };
  sheets: { configured: boolean; sheetId: string | null };
};

export default function IntegrationsPage() {
  const { data, reload } = useApi<Cfg>("/api/integrations");
  const [c, setC] = useState<Cfg | null>(null);
  useEffect(() => setC(data), [data]);
  const [testTo, setTestTo] = useState("");
  if (!c) return <Spinner />;

  async function save(section: string, payload: object) {
    try {
      await apiFetch("/api/integrations", { method: "PUT", body: { section, ...payload } });
      toast("Saved");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  async function test() {
    try {
      const m = await apiFetch<{ status: string; error: string | null }>("/api/whatsapp", { body: { to: testTo } });
      toast(`Test: ${m.status}${m.error ? " - " + m.error : ""}`, m.status === "FAILED" ? "err" : "ok");
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  return (
    <div className="space-y-4">
      <h1 className="page-title">Integrations</h1>

      <section className="card space-y-3 p-4">
        <h3 className="font-bold text-navy-700 dark:text-gold-300">TallyPrime (XML)</h3>
        <p className="text-sm text-slate-500">
          Default is dry run: vouchers are exported as XML files and imported in TallyPrime by you. Live posting needs three things: TALLY_ALLOW_LIVE=true in .env
          (now: <b>{c.tally.serverAllowsLive ? "allowed" : "not allowed"}</b>), the switch below, and a confirmation each time.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Tally URL (TallyPrime > F1 Help > Settings > Connectivity, port 9000)">
            <input className="input" placeholder="http://localhost:9000" value={c.tally.url ?? ""} onChange={(e) => setC({ ...c, tally: { ...c.tally, url: e.target.value } })} />
          </Field>
          <Field label="Company name exactly as in TallyPrime (optional)">
            <input className="input" value={c.tally.companyName ?? ""} onChange={(e) => setC({ ...c, tally: { ...c.tally, companyName: e.target.value } })} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={c.tally.liveEnabled} onChange={(e) => setC({ ...c, tally: { ...c.tally, liveEnabled: e.target.checked } })} /> Allow live posting to this Tally URL
        </label>
        <button className="btn-primary" onClick={() => save("tally", { url: c.tally.url, companyName: c.tally.companyName, liveEnabled: c.tally.liveEnabled })}>
          Save Tally settings
        </button>
        <h4 className="pt-2 text-sm font-bold">Ledger mapping (names must exist in TallyPrime)</h4>
        <div className="grid gap-3 md:grid-cols-2">
          {Object.entries(c.ledgerKeys).map(([k, meta]) => (
            <Field key={k} label={meta.label}>
              <input className="input" value={c.ledgers[k] ?? ""} onChange={(e) => setC({ ...c, ledgers: { ...c.ledgers, [k]: e.target.value } })} />
            </Field>
          ))}
        </div>
        <button className="btn-primary" onClick={() => save("ledgers", { ledgers: c.ledgers })}>
          Save ledger mapping
        </button>
        <p className="text-xs text-slate-500">Changes apply to vouchers prepared after saving. Delete and prepare again to rebuild a pending voucher.</p>
      </section>

      <section className="card space-y-3 p-4">
        <h3 className="font-bold text-navy-700 dark:text-gold-300">WhatsApp notifications (Meta WhatsApp Cloud API)</h3>
        <p className="text-sm text-slate-500">
          When on, staff get a WhatsApp on their saved mobile for: new staff, leave applied / approved / rejected, salary generated, salary paid, advance / loan. Admin numbers below get the same plus new leave requests.
          API token: <b>{c.whatsapp.configured ? "set in .env" : "not set (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID)"}</b>.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={c.whatsapp.enabled} onChange={(e) => setC({ ...c, whatsapp: { ...c.whatsapp, enabled: e.target.checked } })} /> WhatsApp notifications on (messages are logged)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={c.whatsapp.live} onChange={(e) => setC({ ...c, whatsapp: { ...c.whatsapp, live: e.target.checked } })} /> Live: really send (off = dry run, log only)
        </label>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Admin numbers (comma separated)">
            <input className="input" value={c.whatsapp.adminNumbers ?? ""} onChange={(e) => setC({ ...c, whatsapp: { ...c.whatsapp, adminNumbers: e.target.value } })} />
          </Field>
          <Field label="Approved template name (optional)">
            <input className="input" value={c.whatsapp.template ?? ""} onChange={(e) => setC({ ...c, whatsapp: { ...c.whatsapp, template: e.target.value } })} />
          </Field>
          <Field label="Template language">
            <input className="input" value={c.whatsapp.lang} onChange={(e) => setC({ ...c, whatsapp: { ...c.whatsapp, lang: e.target.value } })} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">Meta allows free-text messages only within 24 h of the person messaging you. For other messages create a template with one variable {"{{1}}"} and enter its name here.</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => save("whatsapp", c.whatsapp)}>
            Save WhatsApp settings
          </button>
          <input className="input max-w-[200px]" placeholder="Test number" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
          <button className="btn-outline" onClick={test} disabled={!testTo}>
            Send test
          </button>
        </div>
      </section>

      <section className="card space-y-3 p-4">
        <h3 className="font-bold text-navy-700 dark:text-gold-300">Staff sign-up with OTP</h3>
        <p className="text-sm text-slate-500">
          Staff open the login page, click &quot;Staff sign-up (OTP)&quot;, enter the mobile number saved in Staff Master, get an OTP on WhatsApp and set a password. Needs WhatsApp live.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={c.otp.enabled} onChange={(e) => setC({ ...c, otp: { enabled: e.target.checked } })} /> Allow OTP sign-up for this company
        </label>
        <button className="btn-primary" onClick={() => save("otp", c.otp)}>
          Save
        </button>
      </section>
    </div>
  );
}

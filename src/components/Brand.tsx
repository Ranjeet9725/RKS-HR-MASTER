export function BrandMark({ size = 40, logo }: { size?: number; logo?: string | null }) {
  if (logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logo} alt="Logo" style={{ width: size, height: size }} className="rounded-lg bg-white object-contain p-0.5" />;
  }
  return (
    <div
      style={{ width: size, height: size, fontSize: size * 0.34 }}
      className="flex items-center justify-center rounded-lg border-2 border-gold-500 bg-navy-800 font-extrabold tracking-tight text-gold-400"
    >
      RKS
    </div>
  );
}

export function BrandBlock({ dark = true }: { dark?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <BrandMark size={48} />
      <div>
        <div className={`text-xl font-extrabold tracking-wide ${dark ? "text-white" : "text-navy-800"}`}>
          RKS <span className="text-gold-400">HR MASTER</span>
        </div>
        <div className={`text-[11px] font-semibold tracking-[0.2em] ${dark ? "text-gold-300" : "text-gold-600"}`}>SMART MANAGEMENT. COMPLETE CONTROL.</div>
      </div>
    </div>
  );
}

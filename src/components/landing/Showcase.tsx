"use client";
import React, { useEffect, useState } from "react";
import { Banknote, CheckCircle2, CloudOff, FileCheck2, LineChart, MapPin, Users, Wifi, WifiOff, Loader2, Lock } from "lucide-react";

const TABS = [
  { key: "clients", icon: Users, title: "Clients & loans", text: "One register for every borrower, with approvals and 24-instalment schedules." },
  { key: "repay", icon: Banknote, title: "Repayments & receipts", text: "Record collections at the counter or in the field and issue receipts instantly." },
  { key: "docs", icon: FileCheck2, title: "Document vault", text: "Every file stored securely, with a signed approval trail." },
  { key: "field", icon: MapPin, title: "Field operations", text: "Visits, client mapping and follow-up for officers on the road." },
  { key: "reports", icon: LineChart, title: "Reports & insight", text: "Portfolio, recovery and officer performance, without the spreadsheets." },
  { key: "offline", icon: CloudOff, title: "Works offline", text: "Keep serving clients when the network drops. It syncs when it returns." },
];
const MS = 7000;

function Pill({ c, children }: { c: "g" | "a" | "b" | "r"; children: React.ReactNode }) {
  const m = { g: "bg-emerald-50 text-emerald-700", a: "bg-amber-50 text-amber-700", b: "bg-blue-50 text-blue-700", r: "bg-red-50 text-red-700" }[c];
  return <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${m}`}>{children}</span>;
}

function Scene({ k }: { k: string }) {
  if (k === "clients") {
    const rows: [string, string, string, "g" | "a" | "b"][] = [["Ama S.", "Salary loan", "Approved", "g"], ["Kofi M.", "SME loan", "In review", "b"], ["Efua A.", "Salary loan", "Active", "g"], ["Yaw B.", "SME loan", "Pending docs", "a"], ["Abena T.", "Salary loan", "Active", "g"]];
    return (
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 rounded-xl bg-black/[0.04] px-3 py-2 text-[12px] text-[var(--grims-ink-tertiary)]"><Users className="h-3.5 w-3.5" /> Search clients…</div>
        {rows.map(([n, p, s, c], i) => (
          <div key={n} className="grims-rise flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm" style={{ ["--d" as string]: `${i * 90}ms` }}>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--grims-navy)] text-[11px] font-black text-white">{n.slice(0, 2).toUpperCase()}</span>
            <div className="min-w-0 flex-1"><div className="text-[13px] font-bold">{n}</div><div className="text-[11px] text-[var(--grims-ink-tertiary)]">{p}</div></div>
            <Pill c={c}>{s}</Pill>
          </div>
        ))}
      </div>
    );
  }
  if (k === "repay") {
    return (
      <div className="grid gap-4 sm:grid-cols-[1.1fr_1fr]">
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--grims-gold)]">Repayment schedule</div>
          <div className="mt-3 flex items-end justify-between"><span className="text-[32px] font-black tracking-tight">17<span className="text-[var(--grims-ink-tertiary)]"> / 24</span></span><Pill c="g">On track</Pill></div>
          <div className="mt-4 grid grid-cols-12 gap-1.5">
            {Array.from({ length: 24 }).map((_, i) => <span key={i} className={`h-6 rounded-md ${i < 17 ? "grims-grow-y bg-[var(--grims-navy)]" : "bg-black/10"}`} style={{ ["--d" as string]: `${i * 40}ms` }} />)}
          </div>
        </div>
        <div className="grims-pop relative rounded-2xl border-2 border-dashed border-[var(--grims-gold)]/60 bg-[#FFFDF6] p-5" style={{ ["--d" as string]: "500ms" }}>
          <div className="flex items-center gap-2 text-[12px] font-extrabold"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Receipt issued</div>
          <div className="mt-3 space-y-2 text-[11.5px] text-[var(--grims-ink-secondary)]">
            {[["Receipt no.", "GAR-0001"], ["Amount", "GH₵ 350.00"], ["Method", "Cash"], ["Sent by SMS", "Yes"]].map(([a, b]) => <div key={a} className="flex justify-between border-b border-dashed border-black/10 pb-1.5"><span>{a}</span><b className="text-[var(--grims-ink)]">{b}</b></div>)}
          </div>
          <div className="mt-3 text-center text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--grims-gold)]">Illustrative sample</div>
        </div>
      </div>
    );
  }
  if (k === "docs") {
    const rows: [string, "g" | "a" | "b"][] = [["Loan agreement.pdf", "g"], ["Guarantor form.pdf", "a"], ["Ghana Card scan.jpg", "g"], ["Site visit report.docx", "b"]];
    return (
      <div className="grid gap-4 sm:grid-cols-[1.2fr_1fr]">
        <div className="space-y-2.5">
          {rows.map(([n, c], i) => (
            <div key={n} className="grims-rise flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm" style={{ ["--d" as string]: `${i * 90}ms` }}>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--grims-gold-muted)]"><FileCheck2 className="h-4 w-4 text-[var(--grims-gold)]" /></span>
              <span className="min-w-0 flex-1 truncate text-[13px] font-bold">{n}</span>
              <Pill c={c}>{c === "g" ? "Approved" : c === "a" ? "Awaiting approval" : "Uploaded"}</Pill>
            </div>
          ))}
        </div>
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--grims-navy)] p-6 text-center text-white">
          <span className="grims-pop flex h-20 w-20 items-center justify-center rounded-full bg-[#E2C17E] text-[var(--grims-navy)]" style={{ ["--d" as string]: "600ms" }}><Lock className="h-9 w-9" /></span>
          <div className="mt-4 text-[15px] font-black">Encrypted &amp; audited</div>
          <div className="mt-1 text-[11.5px] text-white/65">Every view, download and approval is recorded.</div>
        </div>
      </div>
    );
  }
  if (k === "field") {
    const pins = [[80, 70], [200, 130], [310, 60], [150, 200], [330, 190]];
    return (
      <div className="relative overflow-hidden rounded-2xl bg-[#E8EEE3]">
        <svg viewBox="0 0 400 260" className="w-full">
          <g stroke="#fff" strokeWidth="10" fill="none" strokeLinecap="round" opacity=".9"><path d="M-10 120 C80 90 140 170 230 120 S360 90 420 140" /><path d="M120 -10 C140 80 100 160 160 270" /><path d="M300 -10 C280 90 340 170 310 270" /></g>
          <g fill="#CFDCC6"><rect x="20" y="150" width="70" height="60" rx="10" /><rect x="230" y="150" width="60" height="50" rx="10" /><rect x="330" y="20" width="50" height="60" rx="10" /><rect x="30" y="20" width="60" height="40" rx="10" /></g>
          <path d="M80 70 L200 130 L310 60 L330 190 L150 200" stroke="#0F2A4A" strokeWidth="3.5" strokeDasharray="7 7" fill="none" strokeLinecap="round"><animate attributeName="stroke-dashoffset" from="140" to="0" dur="3s" repeatCount="indefinite" /></path>
          {pins.map(([x, y], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <circle r="16" fill="#B8974B" opacity=".25"><animate attributeName="r" values="10;22;10" dur="2.4s" begin={`${i * 0.4}s`} repeatCount="indefinite" /></circle>
              <circle r="9" fill="#0F2A4A" stroke="#fff" strokeWidth="3" />
            </g>
          ))}
        </svg>
        <div className="absolute bottom-3 left-3 rounded-xl bg-white/90 px-3 py-2 text-[11.5px] font-bold shadow backdrop-blur">5 client visits planned today</div>
      </div>
    );
  }
  if (k === "reports") {
    return (
      <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--grims-gold)]">Monthly repayments</div>
          <div className="mt-4 flex h-36 items-end gap-2">
            {[40, 58, 46, 72, 64, 88, 76, 100].map((h, i) => <span key={i} className="grims-grow-y flex-1 rounded-t-lg" style={{ height: `${h}%`, background: i === 7 ? "linear-gradient(#E2C17E,#B8974B)" : "#0F2A4A", opacity: i === 7 ? 1 : 0.8, ["--d" as string]: `${i * 80}ms` }} />)}
          </div>
        </div>
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-5 shadow-sm">
          <svg viewBox="0 0 100 100" className="h-28 w-28"><circle cx="50" cy="50" r="38" fill="none" stroke="rgba(15,23,42,.08)" strokeWidth="14" /><circle cx="50" cy="50" r="38" fill="none" stroke="#B8974B" strokeWidth="14" strokeLinecap="round" strokeDasharray="172 239" transform="rotate(-90 50 50)"><animate attributeName="stroke-dasharray" from="0 239" to="172 239" dur="1.4s" fill="freeze" /></circle><text x="50" y="56" textAnchor="middle" fontSize="20" fontWeight="800">72%</text></svg>
          <div className="mt-2 text-[12px] font-bold">Recovery rate</div><div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--grims-gold)]">Illustrative sample</div>
        </div>
      </div>
    );
  }
  return <OfflineScene />;
}

function OfflineScene() {
  const [step, setStep] = useState(0);
  useEffect(() => { const t = [setTimeout(() => setStep(1), 1300), setTimeout(() => setStep(2), 2900), setTimeout(() => setStep(3), 4400)]; return () => t.forEach(clearTimeout); }, []);
  const items = ["Repayment · GH₵ 350", "Client visit note", "Receipt photo"];
  return (
    <div className="grid gap-4 sm:grid-cols-[1fr_1.1fr]">
      <div className={`flex flex-col items-center justify-center rounded-2xl p-6 text-center transition-colors duration-700 ${step < 2 ? "bg-amber-50" : "bg-emerald-50"}`}>
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white shadow">{step < 2 ? <WifiOff className="h-7 w-7 text-amber-600" /> : <Wifi className="h-7 w-7 text-emerald-600" />}</span>
        <div className="mt-3 text-[14px] font-black">{step < 2 ? "No network" : step < 3 ? "Back online, syncing…" : "All synced"}</div>
        <div className="mt-1 text-[11.5px] text-[var(--grims-ink-secondary)]">{step < 2 ? "Work continues on the offline desk." : "Nothing was lost."}</div>
      </div>
      <div className="space-y-2.5">
        {items.map((n, i) => (
          <div key={n} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm">
            <span className="min-w-0 flex-1 truncate text-[13px] font-bold">{n}</span>
            {step >= 3 ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : step === 2 ? <Loader2 className="h-4 w-4 animate-spin text-[var(--grims-gold)]" /> : <Pill c="a">Queued</Pill>}
          </div>
        ))}
        <div className="text-center text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--grims-gold)]">Illustrative sample</div>
      </div>
    </div>
  );
}

/** Interactive product tour: pick a capability and watch a live-feeling mock of that screen. Auto-advances. */
export function Showcase() {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => setI((x) => (x + 1) % TABS.length), MS);
    return () => clearTimeout(t);
  }, [i, paused]);
  const cur = TABS[i];
  return (
    <div className="grid gap-5 lg:grid-cols-[0.9fr_1.4fr]" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
        {TABS.map((t, n) => {
          const on = n === i;
          return (
            <button key={t.key} type="button" onClick={() => setI(n)}
              className={`relative min-w-[230px] shrink-0 overflow-hidden rounded-3xl p-4 text-left transition-all duration-300 lg:min-w-0 ${on ? "bg-[var(--grims-navy)] text-white shadow-[0_24px_50px_-24px_rgba(15,42,74,0.8)] lg:translate-x-2" : "border border-white/80 bg-white/70 backdrop-blur hover:bg-white"}`}>
              <div className="flex items-center gap-3">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${on ? "bg-white/15" : "bg-[var(--grims-gold-muted)]"}`}><t.icon className={`h-5 w-5 ${on ? "text-[#F1D58E]" : "text-[var(--grims-gold)]"}`} /></span>
                <div className="min-w-0">
                  <div className="text-[17px] font-black tracking-[-0.02em]">{t.title}</div>
                  <div className={`overflow-hidden text-[12.5px] leading-snug transition-all duration-300 ${on ? "mt-1 max-h-16 text-white/70" : "max-h-0"}`}>{t.text}</div>
                </div>
              </div>
              {on && !paused && <span key={`${i}-bar`} className="absolute bottom-0 left-0 h-[3px] bg-[#F1D58E]" style={{ animation: `grimsGrowX ${MS}ms linear both`, transformOrigin: "left", width: "100%" }} />}
            </button>
          );
        })}
      </div>

      <div className="relative overflow-hidden rounded-[32px] border border-white/80 bg-white/60 shadow-[var(--shadow-lg)] backdrop-blur-xl">
        <div className="flex items-center gap-2 border-b border-black/5 bg-white/70 px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[#FF6058]" /><span className="h-2.5 w-2.5 rounded-full bg-[#FFBD2E]" /><span className="h-2.5 w-2.5 rounded-full bg-[#28CA41]" />
          <span className="ml-3 flex-1 truncate rounded-full bg-black/[0.05] px-3 py-1 text-[11px] font-semibold text-[var(--grims-ink-secondary)]">grims · {cur.title.toLowerCase()}</span>
        </div>
        <div key={cur.key} className="grims-fade-in min-h-[330px] bg-gradient-to-br from-[#F4F1EA] to-[#E9E4D6] p-5 sm:p-7">
          <Scene k={cur.key} />
        </div>
      </div>
    </div>
  );
}

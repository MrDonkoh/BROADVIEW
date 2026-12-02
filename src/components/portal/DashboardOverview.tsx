"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Users,
  Building2,
  UserCog,
  FileText,
  Clock,
  Briefcase,
  Wallet,
  Receipt,
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Layers,
  Loader2,
  RefreshCw,
  BarChart3,
  CloudOff,
  MessageSquare,
  Camera,
} from "lucide-react";
import { CountUp, LiveClock, Reveal } from "@/components/ui/motion";
import { AreaChart, Donut, GroupedBars, Gauge, PALETTE } from "@/components/ui/charts";
import {
  AuditLogRecord,
  DocumentRecord,
  NotificationRecord,
  OfficeRecord,
  SessionUser,
  UserRecord,
} from "@/types/database";

interface DashboardProps {
  user: SessionUser;
  scopeMode: "REGIONAL_WIDE" | "DISTRICT_ISOLATED";
  effectiveOfficeFilter: string;
  metrics: { totalRegisteredStaff: number; numberOfDistrictOffices: number } & Record<string, number>;
  offices: OfficeRecord[];
  regionalAuthorizers: UserRecord[];
  staff?: UserRecord[];
  documents: DocumentRecord[];
  auditLogs: AuditLogRecord[];
  notifications: NotificationRecord[];
  onNavigateModule: (moduleKey: string) => void;
}

type Row = { name: string; loans: number; active: number; inArrears: number; disbursed: number; paid: number; outstanding: number; arrears: number; recoveryRate: number | null; par: number | null };
type Analytics = {
  asAt: string;
  dataAsAt: string;
  totals: Row & { repayable: number; overpaid?: number; overpaidLoans?: number };
  status: Record<string, number>;
  byOffice: Row[];
  byProduct: Array<Row & { repayable: number }>;
  collections: { thisMonth: number; thisMonthCount: number; lastMonth: number; ytd: number; receiptsInGrims: number };
  expired: { loans: number; outstanding: number };
  monthly: Array<{ key: string; label: string; amount: number; count: number }>;
};

const ghs = (n: number) => `GH₵ ${Math.round(n).toLocaleString("en-GH")}`;
const ghsShort = (n: number) => (Math.abs(n) >= 1e6 ? `GH₵ ${(n / 1e6).toFixed(2)}M` : Math.abs(n) >= 1e3 ? `GH₵ ${(n / 1e3).toFixed(1)}K` : `GH₵ ${Math.round(n)}`);
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${(n * 100).toFixed(1)}%`);
const OFFICE_KEY: Record<string, string> = { "REG-HQ": "REGIONAL OFFICE", "DIST-A": "MADINA", "DIST-B": "NEWTOWN", "DIST-C": "DOME", "DIST-D": "TEMA", "DIST-E": "AMA ZONAL", "DIST-F": "WEIJA" };

export function DashboardOverview({ user, scopeMode, effectiveOfficeFilter, metrics, offices, staff, documents, auditLogs, notifications, onNavigateModule }: DashboardProps) {
  const [a, setA] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [off, setOff] = useState<{ overdueDevices: number; receiptsToReview: number } | null>(null);
  useEffect(() => {
    fetch("/api/offline/activity?summary=1", { cache: "no-store" }).then((r) => r.json()).then((j) => j.ok && j.allowed && setOff(j)).catch(() => {});
  }, []);
  const officeParam = effectiveOfficeFilter && effectiveOfficeFilter !== "ALL" ? effectiveOfficeFilter : "";

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const r = await fetch(`/api/ledger/analytics${officeParam ? `?officeId=${encodeURIComponent(officeParam)}` : ""}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.message || "Could not load figures.");
      setA(j);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load figures.");
    } finally {
      setLoading(false);
    }
  }, [officeParam]);
  useEffect(() => { load(); }, [load]);

  const realDocs = documents.filter(
    (d) => !d.isDemoData && d.status !== "SOFT_DELETED" && !d.softDeleteState?.isSoftDeleted
  );
  const pendingDocs = realDocs.filter((d) => ["PENDING", "PENDING_REVIEW"].includes(String(d.status))).length;
  const realStaff = (staff || []).filter((u) => !u.isDemoData);
  const activeStaff = realStaff.filter((u) => u.status === "ACTIVE").length;
  const districts = offices.filter((o) => o.officeType === "DISTRICT").length;
  const realNotifications = notifications.filter((n) => !n.isDemoData);
  const t = a?.totals;
  const change = a && a.collections.lastMonth > 0 ? (a.collections.thisMonth - a.collections.lastMonth) / a.collections.lastMonth : null;

  const pctFmt = (n: number) => `${(n * 100).toFixed(1)}%`;
  type Card = { label: string; num?: number; fmt?: (n: number) => string; text?: string; sub: string; icon: React.ComponentType<{ className?: string }>; to: string; tone?: string };
  const cards: Card[] = t
    ? [
        { label: "Loans on book", num: t.loans, sub: `${t.active.toLocaleString()} still owing · ${(a!.status.CLOSED || 0).toLocaleString()} fully paid`, icon: Briefcase, to: "LOAN_MANAGEMENT" },
        { label: "Outstanding portfolio", num: t.outstanding, fmt: ghsShort, sub: ghs(t.outstanding), icon: Wallet, to: "REPORTS_ANALYTICS" },
        { label: "Total repayments", num: t.paid, fmt: ghsShort, sub: `of ${ghsShort(t.repayable)} repayable`, icon: Receipt, to: "COLLECTIONS_RECEIPTS", tone: "good" },
        { label: "Total portfolio", num: t.repayable, fmt: ghsShort, sub: `${ghsShort(t.disbursed)} principal + ${ghsShort(t.repayable - t.disbursed)} interest`, icon: Layers, to: "REPORTS_ANALYTICS" },
        { label: "Portfolio at risk", ...(t.par == null ? { text: "—" } : { num: t.par, fmt: pctFmt }), sub: "Outstanding of loans in arrears", icon: AlertTriangle, to: "REPORTS_ANALYTICS", tone: (t.par ?? 0) > 0.3 ? "bad" : (t.par ?? 0) > 0.1 ? "warn" : "good" },
        { label: "Recovery rate", ...(t.recoveryRate == null ? { text: "—" } : { num: t.recoveryRate, fmt: pctFmt }), sub: "Paid ÷ amount due to date", icon: Activity, to: "REPORTS_ANALYTICS", tone: (t.recoveryRate ?? 0) >= 0.8 ? "good" : (t.recoveryRate ?? 0) >= 0.5 ? "warn" : "bad" },
        { label: "Monthly repayments received", num: a!.collections.thisMonth, fmt: ghsShort, sub: `${a!.collections.thisMonthCount} ${a!.collections.thisMonthCount === 1 ? "repayment" : "repayments"} this month${change === null ? "" : ` · ${change >= 0 ? "▲" : "▼"} ${Math.abs(change * 100).toFixed(0)}% vs last month`}`, icon: Receipt, to: "COLLECTIONS_RECEIPTS" },
        { label: "Staff", num: realStaff.length ? activeStaff : metrics.totalRegisteredStaff, sub: realStaff.length ? `active of ${realStaff.length} accounts · ${districts} district offices` : `${districts} district offices`, icon: UserCog, to: "STAFF_MANAGEMENT" },
        { label: "Documents", num: realDocs.length, sub: `${pendingDocs} awaiting authorisation`, icon: FileText, to: "DOCUMENT_VAULT" },
      ]
    : [];

  const toneText = (tone?: string) => (tone === "good" ? "text-emerald-600" : tone === "warn" ? "text-amber-600" : tone === "bad" ? "text-red-600" : "text-[var(--grims-ink)]");
  const toneCls = (tone?: string) => (tone === "good" ? "text-emerald-600" : tone === "warn" ? "text-amber-600" : tone === "bad" ? "text-red-600" : "");
  const maxOut = a ? Math.max(...a.byOffice.map((r) => r.outstanding), 1) : 1;
  const maxMonth = a ? Math.max(...a.monthly.map((m) => m.amount), 1) : 1;

  const greeting = new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening";
  const firstName = user.fullName.replace(/^(mr|mrs|ms|miss|dr|prof|rev)\.?\s+/i, "").split(" ")[0];
  const scopeLabel = scopeMode === "REGIONAL_WIDE" && !officeParam ? "All Offices" : user.officeName;

  return (
    <div className="space-y-7">
      {/* ── Hero: frosted glass over the warm wash, with action chips ── */}
      <section className="grims-glass relative isolate overflow-hidden rounded-[36px]">
        <div aria-hidden className="absolute -right-16 -top-20 -z-10 h-72 w-72 rounded-full bg-[#B8974B]/25 blur-3xl" />
        <div aria-hidden className="absolute -bottom-24 left-1/3 -z-10 h-72 w-72 rounded-full bg-[#78805C]/25 blur-3xl" />
        <div className="grid gap-8 px-6 py-8 sm:px-10 sm:py-11 lg:grid-cols-[1.5fr_1fr] lg:items-center">
          <div className="min-w-0">
            <div className="grims-rise grims-pill" style={{ ["--d" as string]: "0ms" }}>
              <span className="grims-live-dot" />
              {scopeLabel}
            </div>
            <h1 className="grims-rise grims-display mt-5 text-[clamp(2.4rem,6vw,5.2rem)] text-[var(--grims-ink)]" style={{ ["--d" as string]: "90ms" }}>
              Good {greeting},<br />
              <span className="grims-gold-text">{firstName}.</span>
            </h1>
            <p className="grims-rise mt-5 max-w-xl text-[14.5px] leading-relaxed text-[var(--grims-ink-secondary)]" style={{ ["--d" as string]: "190ms" }}>
              Live figures from the repayment ledger{a ? ` · as at ${new Date(a.asAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : ""}.
            </p>
            <div className="grims-rise mt-7 flex flex-wrap items-center gap-2.5" style={{ ["--d" as string]: "280ms" }}>
              <button onClick={() => onNavigateModule("REPORTS_ANALYTICS")} className="grims-btn-primary group">
                <BarChart3 className="h-4 w-4" /> Full analytics <ArrowUpRight className="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </button>
              {([["COLLECTIONS_RECEIPTS", "Record repayment", Receipt], ["CLIENT_REGISTER", "Find a client", Users], ["PHYSICAL_RECEIPTS", "Submit receipts", Camera]] as const).map(([k, l, Icon]) => (
                <button key={k} type="button" onClick={() => onNavigateModule(k)} className="grims-btn-ghost group">
                  <Icon className="h-3.5 w-3.5 text-[var(--grims-gold)]" /> {l}
                </button>
              ))}
              <button onClick={load} disabled={loading} aria-label="Refresh figures" className="grims-btn-ghost !px-3.5 disabled:opacity-50">
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* System status */}
          <div className="grims-rise relative overflow-hidden rounded-3xl bg-[var(--grims-navy)] p-5 text-white shadow-[0_30px_60px_-30px_rgba(15,42,74,0.8)]" style={{ ["--d" as string]: "340ms" }}>
            <div className="flex items-center justify-between text-[10.5px] uppercase tracking-[0.18em] text-white/60">
              <span>System status</span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300"><span className="grims-live-dot" /> Online</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-4">
              {[
                { k: "Offices", v: offices.length },
                { k: "Districts", v: districts },
                { k: "Staff", v: realStaff.length ? activeStaff : metrics.totalRegisteredStaff },
              ].map((x) => (
                <div key={x.k}>
                  <div className="text-3xl font-black tabular-nums"><CountUp value={x.v} duration={900} /></div>
                  <div className="text-[10.5px] uppercase tracking-wider text-white/55">{x.k}</div>
                </div>
              ))}
            </div>
            <div className="mt-5 border-t border-white/15 pt-3 text-[10.5px] text-white/60">
              <div className="flex items-center justify-between"><span>Live time</span><LiveClock className="text-white/90" /></div>
              <div className="mt-1 flex items-center justify-between"><span>Ledger as at</span><span className="tabular-nums text-white/90">{a ? new Date(a.dataAsAt || a.asAt).toLocaleDateString("en-GB", { dateStyle: "medium" }) : "—"}</span></div>
            </div>
            <div className="absolute -bottom-12 -right-12 h-32 w-32 rounded-full bg-[#B8974B]/30 blur-3xl" />
          </div>
        </div>
      </section>

      {err && <div className="grims-card border-red-200 bg-red-50 p-3 text-xs text-red-700">{err}</div>}
      {!a && loading && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="grims-card relative h-[132px] overflow-hidden">
              <div className="absolute inset-0 -translate-x-full animate-[grimsShimmer_1.8s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/60 to-transparent" />
            </div>
          ))}
        </div>
      )}

      {a && (
        <>
          {/* Quick actions (phones) */}
          <div className="grid grid-cols-4 gap-2 lg:hidden">
            {([
              ["FIELD_OPERATIONS", "Record payment", Receipt],
              ["PHYSICAL_RECEIPTS", "Submit receipts", Camera],
              ["OFFLINE", "Offline desk", CloudOff],
              ["COMMUNICATION_CENTRE", "Messages", MessageSquare],
            ] as const).map(([k, l, Icon]) => (
              <button key={k} type="button" onClick={() => (k === "OFFLINE" ? (window.location.href = "/offline") : onNavigateModule(k))}
                className="grims-card-interactive flex flex-col items-center gap-1.5 px-1 py-3 text-center text-[10px] font-semibold leading-tight text-[var(--grims-ink)] cursor-pointer">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#B8974B]/15 text-[#B8974B]"><Icon className="h-4 w-4" /></span>
                {l}
              </button>
            ))}
          </div>

          {/* ── Stat cards ── */}
          <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
            {cards.map((c, i) => (
              <Reveal key={c.label} delay={i * 60} className="min-w-0">
                <button type="button" onClick={() => onNavigateModule(c.to)} className="group grims-card-interactive h-full w-full min-w-0 p-4 text-left sm:p-6 cursor-pointer">
                  <div className="relative flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="grims-label">{c.label}</div>
                      <div className={`mt-3 grims-stat-value text-[clamp(1.4rem,2.8vw,2.4rem)] ${toneText(c.tone)}`}>
                        {c.num != null ? <CountUp value={c.num} format={c.fmt} /> : c.text}
                      </div>
                    </div>
                    <div className="hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#B8974B]/10 text-[#B8974B] transition-all duration-300 group-hover:bg-[#B8974B] group-hover:text-[#0A192F] group-hover:rotate-[-6deg] group-hover:scale-105">
                      <c.icon className="h-5 w-5" />
                    </div>
                  </div>
                  <div className="relative mt-4 flex items-center justify-between border-t border-black/[0.07] pt-3 text-[11.5px] leading-snug text-[var(--grims-ink-secondary)] sm:text-[12px]">
                    <span className="min-w-0 truncate">{c.sub}</span>
                    <ArrowUpRight className="hidden h-3.5 w-3.5 shrink-0 ml-2 -translate-x-1 opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100 text-[#B8974B] sm:block" />
                  </div>
                </button>
              </Reveal>
            ))}
          </div>

          {/* ── Charts ── */}
          <div className="grid gap-5 lg:grid-cols-5">
            <Reveal className="lg:col-span-3">
              <div className="grims-card h-full p-5 sm:p-6">
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--grims-ink-secondary)]"><Activity className="h-4 w-4 text-[#B8974B]" /> Repayment trend — hover for amounts</h3>
                  <span className="text-[11px] text-[var(--grims-ink-tertiary)]">Last 12 months</span>
                </div>
                <AreaChart points={a.monthly.map((m) => ({ label: m.label.split(" ")[0], value: m.amount }))} fmt={ghsShort} />
              </div>
            </Reveal>
            <Reveal className="lg:col-span-2" delay={80}>
              <div className="grims-card h-full p-5 sm:p-6">
                <h3 className="mb-4 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--grims-ink-secondary)]"><Wallet className="h-4 w-4 text-[#B8974B]" /> Where the money stands</h3>
                <Donut centre={t ? pct(t.paid / Math.max(t.repayable, 1)) : "—"} sub="of portfolio repaid"
                  data={t ? [{ label: "Repaid", value: Math.round(t.paid), color: "#0F2A4A" }, { label: "Outstanding", value: Math.round(Math.max(0, t.outstanding - t.arrears)), color: "#B8974B" }, { label: "In arrears", value: Math.round(t.arrears), color: "#C77D5A" }] : []} />
              </div>
            </Reveal>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Reveal>
              <div className="grims-card h-full p-5 sm:p-6">
                <h3 className="mb-4 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--grims-ink-secondary)]"><Layers className="h-4 w-4 text-[#B8974B]" /> Portfolio by product</h3>
                <Donut centre={t ? ghsShort(t.repayable) : "—"} sub="total portfolio" data={(a.byProduct || []).map((r, i) => ({ label: r.name, value: Math.round(r.repayable), color: PALETTE[i % PALETTE.length] }))} />
              </div>
            </Reveal>
            <Reveal delay={80}>
              <div className="grims-card h-full p-5 sm:p-6">
                <h3 className="mb-4 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--grims-ink-secondary)]"><Briefcase className="h-4 w-4 text-[#B8974B]" /> Loans by status</h3>
                <Donut centre={t ? t.loans.toLocaleString() : "—"} sub="loans on book" data={Object.entries(a.status || {}).filter(([, v]) => v > 0).map(([k, v], i) => ({ label: k.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()), value: v, color: PALETTE[i % PALETTE.length] }))} />
              </div>
            </Reveal>
            <Reveal delay={160}>
              <div className="grims-card h-full p-5 sm:p-6">
                <h3 className="mb-4 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--grims-ink-secondary)]"><Receipt className="h-4 w-4 text-[#B8974B]" /> Health check</h3>
                <div className="grid grid-cols-3 gap-2">
                  <Gauge value={t?.recoveryRate ?? null} label="Recovery rate" />
                  <Gauge value={t?.par == null ? null : 1 - t.par} label="Loans not at risk" />
                  <Gauge value={t ? t.paid / Math.max(t.repayable, 1) : null} label="Portfolio repaid" color="#0F2A4A" />
                </div>
                <p className="mt-4 text-[11px] leading-snug text-[var(--grims-ink-tertiary)]">Green is healthy, amber needs watching, red needs action.</p>
              </div>
            </Reveal>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Reveal>
              <div className="grims-card h-full p-5 sm:p-6">
                <h3 className="mb-4 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--grims-ink-secondary)]"><Building2 className="h-4 w-4 text-[#B8974B]" /> Outstanding vs arrears by office</h3>
                <GroupedBars aLabel="Outstanding" bLabel="Arrears" fmt={ghsShort} rows={a.byOffice.map((r) => ({ name: offices.find((o) => OFFICE_KEY[o.id] === r.name)?.officeName || r.name, a: r.outstanding, b: r.arrears }))} />
              </div>
            </Reveal>
            <Reveal delay={100}>
              <div className="grims-card h-full p-5 sm:p-6">
                <h3 className="mb-4 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--grims-ink-secondary)]"><Activity className="h-4 w-4 text-[#B8974B]" /> Recovery rate by office</h3>
                <div className="grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-4">
                  {a.byOffice.map((r) => <Gauge key={r.name} value={r.recoveryRate} label={(offices.find((o) => OFFICE_KEY[o.id] === r.name)?.officeName || r.name).replace(/ (District|Zonal) Office| Office/, "")} />)}
                </div>
              </div>
            </Reveal>
          </div>

          {/* ── Product portfolio ── */}
          <Reveal>
            <div className="grims-card overflow-hidden">
              <div className="grims-section-header">
                <Layers className="h-4 w-4 grims-icon" />
                <span>Total portfolio by product</span>
                <span className="ml-auto hidden text-[11px] font-medium normal-case tracking-normal text-[var(--grims-ink-tertiary)] sm:block">Principal + interest · vehicle loans not yet loaded</span>
              </div>
              <div className="divide-y divide-black/[0.06] sm:hidden">
                {(a.byProduct || []).map((r) => (
                  <div key={r.name} className="px-4 py-3 text-xs">
                    <div className="flex items-baseline justify-between gap-2"><span className="font-semibold text-[var(--grims-ink)]">{r.name}</span><span className="font-bold text-[var(--grims-ink)]">{ghs(r.repayable)}</span></div>
                    <div className="mt-1 text-[var(--grims-ink-secondary)]">{r.loans.toLocaleString()} loans · {ghs(r.disbursed)} principal + {ghs(r.repayable - r.disbursed)} interest</div>
                    <div className="mt-0.5 text-[var(--grims-ink-secondary)]">{ghs(r.paid)} repaid · <span className="font-semibold text-[var(--grims-ink)]">{ghs(r.outstanding)} outstanding</span></div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto sm:block">
                <table className="grims-table w-full">
                  <thead>
                    <tr>
                      <th className="text-left">Product</th><th className="text-right">Loans</th><th className="text-right">Principal</th><th className="text-right">Interest</th>
                      <th className="text-right">Total portfolio</th><th className="w-[16%] text-left">Share</th><th className="text-right">Repaid</th><th className="text-right">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(a.byProduct || []).map((r, i) => {
                      const share = t && t.repayable > 0 ? r.repayable / t.repayable : 0;
                      return (
                        <tr key={r.name}>
                          <td className="font-semibold text-[var(--grims-ink)]">{r.name}</td>
                          <td className="text-right tabular-nums">{r.loans.toLocaleString()}</td>
                          <td className="whitespace-nowrap text-right tabular-nums">{ghs(r.disbursed)}</td>
                          <td className="whitespace-nowrap text-right tabular-nums">{ghs(r.repayable - r.disbursed)}</td>
                          <td className="whitespace-nowrap text-right font-semibold tabular-nums text-[var(--grims-ink)]">{ghs(r.repayable)}</td>
                          <td>
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/[0.07]">
                                <div className="grims-grow-x h-full rounded-full bg-gradient-to-r from-[#B8974B] to-[#E2C17E]" style={{ width: `${share * 100}%`, ["--d" as string]: `${200 + i * 90}ms` }} />
                              </div>
                              <span className="w-12 text-right text-[12px] tabular-nums text-[var(--grims-ink-secondary)]">{t && t.repayable > 0 ? pct(share) : "—"}</span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap text-right tabular-nums text-emerald-600">{ghs(r.paid)}</td>
                          <td className="whitespace-nowrap text-right tabular-nums">{ghs(r.outstanding)}</td>
                        </tr>
                      );
                    })}
                    {t && (
                      <tr style={{ background: "rgba(184,151,75,0.10)" }}>
                        <td className="font-black text-[#8a6d2f]">Total</td>
                        <td className="text-right font-bold tabular-nums">{t.loans.toLocaleString()}</td>
                        <td className="whitespace-nowrap text-right font-bold tabular-nums">{ghs(t.disbursed)}</td>
                        <td className="whitespace-nowrap text-right font-bold tabular-nums">{ghs(t.repayable - t.disbursed)}</td>
                        <td className="whitespace-nowrap text-right font-black tabular-nums text-[var(--grims-ink)]">{ghs(t.repayable)}</td>
                        <td className="text-left font-bold tabular-nums text-[var(--grims-ink-secondary)]">100%</td>
                        <td className="whitespace-nowrap text-right font-bold tabular-nums text-emerald-600">{ghs(t.paid)}</td>
                        <td className="whitespace-nowrap text-right font-bold tabular-nums">{ghs(t.outstanding)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {t && (t.overpaidLoans ?? 0) > 0 && (
                <p className="border-t border-black/[0.06] px-5 py-2.5 text-[11px] text-[var(--grims-ink-tertiary)]">
                  Outstanding is the net figure, as in the E-Tool Ledger: it is reduced by {ghs(t.overpaid ?? 0)} paid over the total on {t.overpaidLoans} loans.
                </p>
              )}
            </div>
          </Reveal>

          {/* ── Offices + monthly chart ── */}
          <div className="grid gap-5 lg:grid-cols-5">
            <Reveal className="lg:col-span-3">
              <div className="grims-card h-full overflow-hidden">
                <div className="grims-section-header">
                  <Building2 className="h-4 w-4 grims-icon" />
                  <span>Offices</span>
                  <button onClick={() => onNavigateModule("OFFICE_MANAGEMENT")} className="ml-auto text-[11px] font-semibold normal-case tracking-normal text-[#B8974B] hover:text-black cursor-pointer">Manage offices →</button>
                </div>
                <ul className="divide-y divide-black/[0.06] sm:hidden">
                  {a.byOffice.map((r) => {
                    const ofc = offices.find((o) => OFFICE_KEY[o.id] === r.name);
                    return (
                      <li key={r.name} className="px-4 py-3 text-xs">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold text-[var(--grims-ink)]">{ofc?.officeName || r.name}</span>
                          <span className={`font-semibold ${toneCls((r.recoveryRate ?? 0) >= 0.8 ? "good" : (r.recoveryRate ?? 0) >= 0.5 ? "warn" : "bad")}`}>{pct(r.recoveryRate)}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/[0.07]"><div className="grims-grow-x h-1.5 rounded-full bg-gradient-to-r from-[#B8974B] to-[#E2C17E]" style={{ width: `${(r.outstanding / maxOut) * 100}%` }} /></div>
                        <div className="mt-1 flex justify-between text-[11px] text-[var(--grims-ink-secondary)]"><span>{r.loans} loans · owes {ghsShort(r.outstanding)}</span><span className="text-red-600">arrears {ghsShort(r.arrears)}</span></div>
                      </li>
                    );
                  })}
                </ul>
                <div className="hidden overflow-x-auto sm:block">
                  <table className="grims-table w-full">
                    <thead>
                      <tr>
                        <th className="text-left">Office</th><th className="text-right">Staff</th><th className="text-right">Loans</th>
                        <th className="w-[28%] text-left">Outstanding</th><th className="text-right">Arrears</th><th className="text-right">Recovery</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a.byOffice.map((r, i) => {
                        const ofc = offices.find((o) => OFFICE_KEY[o.id] === r.name);
                        return (
                          <tr key={r.name}>
                            <td className="whitespace-nowrap font-semibold text-[var(--grims-ink)]">{ofc?.officeName || r.name}</td>
                            <td className="text-right tabular-nums">{ofc ? ofc.staffCount : "—"}</td>
                            <td className="text-right tabular-nums">{r.loans.toLocaleString()}</td>
                            <td>
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/[0.07]"><div className="grims-grow-x h-1.5 rounded-full bg-gradient-to-r from-[#B8974B] to-[#E2C17E]" style={{ width: `${(r.outstanding / maxOut) * 100}%`, ["--d" as string]: `${200 + i * 90}ms` }} /></div>
                                <span className="w-20 whitespace-nowrap text-right tabular-nums">{ghsShort(r.outstanding)}</span>
                              </div>
                            </td>
                            <td className="whitespace-nowrap text-right tabular-nums text-red-600">{ghsShort(r.arrears)}</td>
                            <td className={`text-right font-bold tabular-nums ${toneCls((r.recoveryRate ?? 0) >= 0.8 ? "good" : (r.recoveryRate ?? 0) >= 0.5 ? "warn" : "bad")}`}>{pct(r.recoveryRate)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </Reveal>

            <Reveal className="lg:col-span-2" delay={120}>
              <div className="grims-card h-full p-5 sm:p-6">
                <h3 className="mb-5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--grims-ink-secondary)]"><Receipt className="h-4 w-4 text-[#B8974B]" /> Repayments — last 12 months</h3>
                <div className="flex h-44 items-end gap-1.5">
                  {a.monthly.map((m, i) => (
                    <div key={m.key} className="group/bar flex h-full flex-1 flex-col items-center justify-end" title={`${m.label}: ${ghs(m.amount)} (${m.count} payments)`}>
                      <div
                        className="grims-grow-y w-full rounded-t-md bg-gradient-to-t from-[#8a6d2f] via-[#B8974B] to-[#E2C17E] opacity-80 transition-all duration-300 group-hover/bar:opacity-100 "
                        style={{ height: `${(m.amount / maxMonth) * 88}%`, minHeight: m.amount > 0 ? 3 : 0, ["--d" as string]: `${i * 55}ms` }}
                      />
                      <div className="mt-2 text-[9px] font-medium text-[var(--grims-ink-tertiary)]">{m.label.split(" ")[0]}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-black/[0.07] bg-black/[0.03] p-3">
                    <div className="text-[var(--grims-ink-secondary)]">Year to date</div>
                    <div className="mt-1 text-sm font-black tabular-nums text-[var(--grims-ink)]"><CountUp value={a.collections.ytd} format={ghs} /></div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <div className="text-amber-700">Expired, still owing</div>
                    <div className="mt-1 text-sm font-black tabular-nums text-amber-800">{a.expired.loans.toLocaleString()} · {ghsShort(a.expired.outstanding)}</div>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </>
      )}

      {/* ── Activity + attention ── */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Reveal>
          <div className="grims-card h-full overflow-hidden">
            <div className="grims-section-header">
              <Activity className="h-4 w-4 grims-icon" />
              <span>Recent activity</span>
              <button onClick={() => onNavigateModule("AUDIT_LOGS")} className="ml-auto text-[11px] font-semibold normal-case tracking-normal text-[#B8974B] hover:text-black cursor-pointer">Audit log →</button>
            </div>
            <ul className="divide-y divide-black/[0.06]">
              {auditLogs.slice(0, 7).map((log) => (
                <li key={log.id} className="group flex gap-3 px-5 py-3 text-xs transition-colors hover:bg-black/[0.03]">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B8974B] " />
                  <div className="min-w-0">
                    <div className="text-[var(--grims-ink)]">{log.metadata?.summary || log.action.replace(/_/g, " ")}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--grims-ink-tertiary)]">{log.userName} · {new Date(log.timestamp).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</div>
                  </div>
                </li>
              ))}
              {auditLogs.length === 0 && <li className="px-5 py-8 text-center text-xs text-[var(--grims-ink-tertiary)]">No activity yet.</li>}
            </ul>
          </div>
        </Reveal>

        <Reveal delay={100}>
          <div className="grims-card h-full overflow-hidden">
            <div className="grims-section-header">
              <Clock className="h-4 w-4 grims-icon" />
              <span>Needs attention</span>
            </div>
            <ul className="divide-y divide-black/[0.06] text-xs">
              {t && t.inArrears > 0 && (
                <li className="flex items-center justify-between gap-3 px-5 py-3.5"><span className="text-[var(--grims-ink-secondary)]"><b className="font-bold text-[var(--grims-ink)]">{t.inArrears.toLocaleString()}</b> loans are in arrears</span><button onClick={() => onNavigateModule("REPAYMENT_TRACKING")} className="whitespace-nowrap font-semibold text-[#B8974B] hover:text-black cursor-pointer">Review →</button></li>
              )}
              {off && off.overdueDevices > 0 && (
                <li className="flex items-center justify-between gap-3 bg-red-50 px-5 py-3.5"><span className="text-red-700"><b>{off.overdueDevices}</b> device(s) have offline items that haven&apos;t synced for over 24 hours</span><button onClick={() => onNavigateModule("OFFLINE_ACTIVITY")} className="whitespace-nowrap font-semibold text-red-700 hover:text-black cursor-pointer">Check →</button></li>
              )}
              {off && off.receiptsToReview > 0 && (
                <li className="flex items-center justify-between gap-3 px-5 py-3.5"><span className="text-[var(--grims-ink-secondary)]"><b className="font-bold text-[var(--grims-ink)]">{off.receiptsToReview}</b> offline receipts to review</span><button onClick={() => onNavigateModule("OFFLINE_ACTIVITY")} className="whitespace-nowrap font-semibold text-[#B8974B] hover:text-black cursor-pointer">Review →</button></li>
              )}
              {pendingDocs > 0 && (
                <li className="flex items-center justify-between gap-3 px-5 py-3.5"><span className="text-[var(--grims-ink-secondary)]"><b className="font-bold text-[var(--grims-ink)]">{pendingDocs}</b> documents awaiting authorisation</span><button onClick={() => onNavigateModule("AUTHORIZATION_CENTRE")} className="whitespace-nowrap font-semibold text-[#B8974B] hover:text-black cursor-pointer">Open →</button></li>
              )}
              {realStaff.length > 0 && activeStaff < realStaff.length && (
                <li className="flex items-center justify-between gap-3 px-5 py-3.5"><span className="text-[var(--grims-ink-secondary)]"><b className="font-bold text-[var(--grims-ink)]">{realStaff.length - activeStaff}</b> staff accounts not yet active</span><button onClick={() => onNavigateModule("STAFF_MANAGEMENT")} className="whitespace-nowrap font-semibold text-[#B8974B] hover:text-black cursor-pointer">Manage →</button></li>
              )}
              {realNotifications.slice(0, 4).map((n) => (
                <li key={n.id} className="px-5 py-3.5"><div className="font-semibold text-[var(--grims-ink)]">{n.title}</div><div className="text-[var(--grims-ink-secondary)]">{n.message}</div></li>
              ))}
              {!(t && t.inArrears > 0) && pendingDocs === 0 && realNotifications.length === 0 && <li className="px-5 py-8 text-center text-[var(--grims-ink-tertiary)]"><Users className="mx-auto mb-1 h-5 w-5 opacity-40" />Nothing needs attention right now.</li>}
            </ul>
          </div>
        </Reveal>
      </div>
    </div>
  );
}

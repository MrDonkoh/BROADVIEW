"use client";

import { useState } from "react";
import Link from "next/link";
import {
  LayoutDashboard,
  Users,
  Banknote,
  FileCheck2,
  LineChart,
  Settings,
  ArrowRight,
  Search,
  Bell,
  ChevronDown,
} from "lucide-react";
import { BRAND } from "@/lib/shared/platform-logo";
import { TiltCard } from "../_components/effects";

const NAV = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "clients", label: "Clients", icon: Users },
  { key: "loans", label: "Loans", icon: Banknote },
  { key: "documents", label: "Documents", icon: FileCheck2 },
  { key: "reports", label: "Reports", icon: LineChart },
  { key: "settings", label: "Settings", icon: Settings },
];

const KPIS = [
  { label: "Active loans", value: "1,284", change: "+4.2%", tone: "var(--grims-navy)" },
  { label: "Outstanding principal", value: "GH₵ 2.1M", change: "+1.8%", tone: "var(--grims-navy)" },
  { label: "Recovery rate", value: "94%", change: "+0.6%", tone: "var(--grims-success)" },
  { label: "Collected this month", value: "GH₵ 318,400", change: "+12%", tone: "var(--grims-gold)" },
];

const LOANS: Array<{ client: string; office: string; product: string; amount: string; status: "Active" | "Pending review" | "Pending authorisation" | "Written off"; progress: number }> = [
  { client: "Ama Serwaa", office: "Kumasi", product: "Salary loan", amount: "GH₵ 4,500", status: "Active", progress: 71 },
  { client: "Kofi Mensah", office: "Accra HQ", product: "SME working capital", amount: "GH₵ 18,000", status: "Pending authorisation", progress: 0 },
  { client: "Efua Asante", office: "Takoradi", product: "Salary loan", amount: "GH₵ 3,200", status: "Active", progress: 38 },
  { client: "Yaw Boateng", office: "Kumasi", product: "Agro-trade", amount: "GH₵ 9,600", status: "Pending review", progress: 0 },
  { client: "Abena Tetteh", office: "Accra HQ", product: "Salary loan", amount: "GH₵ 5,000", status: "Active", progress: 94 },
  { client: "Kwame Owusu", office: "Tamale", product: "SME working capital", amount: "GH₵ 12,400", status: "Written off", progress: 22 },
];

const STATUS_STYLE: Record<string, string> = {
  Active: "bg-emerald-50 text-emerald-700",
  "Pending review": "bg-blue-50 text-blue-700",
  "Pending authorisation": "bg-amber-50 text-amber-700",
  "Written off": "bg-red-50 text-red-700",
};

export default function DemoPage() {
  const [active, setActive] = useState("dashboard");

  return (
    <main style={{ minHeight: "100vh", background: "var(--grims-bg-subtle)" }} className="pt-16">
      {/* Demo banner */}
      <div className="sticky top-0 z-40 bg-[var(--grims-navy)] px-4 py-2.5 text-center text-[12.5px] font-semibold text-white">
        You're viewing a live demo with sample data — nothing here is saved or real.{" "}
        <Link href="/signup" className="ml-1 underline underline-offset-2">
          Start your own workspace →
        </Link>
      </div>

      <div className="mx-auto flex max-w-[1320px] gap-0">
        {/* Sidebar */}
        <aside className="sticky top-[46px] hidden h-[calc(100vh-46px)] w-[232px] shrink-0 flex-col border-r border-black/5 bg-white/70 px-3 py-5 backdrop-blur lg:flex">
          <div className="flex items-center gap-2.5 px-2 pb-5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white p-[2px] shadow-sm">
              <img src={BRAND.emblem} alt="BROADVIEW" className="h-full w-full object-contain" />
            </span>
            <div className="leading-none">
              <div className="text-[13px] font-black">Acme Microfinance</div>
              <div className="mt-1 text-[9px] font-bold uppercase tracking-[0.18em] text-[var(--grims-gold)]">Demo workspace</div>
            </div>
          </div>
          <nav className="flex flex-col gap-1">
            {NAV.map((n) => {
              const on = n.key === active;
              return (
                <button
                  key={n.key}
                  type="button"
                  onClick={() => setActive(n.key)}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] font-bold transition ${
                    on ? "bg-[var(--grims-navy)] text-white shadow-sm" : "text-[var(--grims-ink-secondary)] hover:bg-black/5"
                  }`}
                >
                  <n.icon className="h-4 w-4" />
                  {n.label}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main */}
        <div className="min-w-0 flex-1 px-5 py-6 sm:px-8">
          {/* Topbar */}
          <div className="mb-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-[13px] text-[var(--grims-ink-tertiary)] shadow-sm">
              <Search className="h-4 w-4" /> Search clients, loans, receipts…
            </div>
            <div className="flex items-center gap-3">
              <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm">
                <Bell className="h-4 w-4 text-[var(--grims-ink-secondary)]" />
                <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[var(--grims-danger)]" />
              </span>
              <div className="flex items-center gap-2 rounded-full bg-white py-1.5 pl-1.5 pr-3 shadow-sm">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--grims-navy)] text-[11px] font-black text-white">OA</span>
                <span className="text-[12.5px] font-bold">Owner Admin</span>
                <ChevronDown className="h-3.5 w-3.5 text-[var(--grims-ink-tertiary)]" />
              </div>
            </div>
          </div>

          {active !== "dashboard" ? (
            <div className="grims-pop grims-card flex flex-col items-center gap-3 rounded-[var(--radius-lg)] p-14 text-center">
              {(() => {
                const section = NAV.find((n) => n.key === active)!;
                return (
                  <>
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--grims-gold-muted)]">
                      <section.icon className="h-6 w-6 text-[var(--grims-gold)]" />
                    </span>
                    <h2 className="text-[18px] font-bold text-[var(--grims-ink)]">{section.label}</h2>
                    <p className="max-w-sm text-[13.5px] text-[var(--grims-ink-secondary)]">
                      This part of the demo is just a preview. Start your own workspace to manage real{" "}
                      {section.label.toLowerCase()} with your team.
                    </p>
                    <Link href="/signup" className="grims-btn-primary mt-2 !px-6 !py-3">
                      Start your workspace <ArrowRight className="h-4 w-4" />
                    </Link>
                  </>
                );
              })()}
            </div>
          ) : (
          <div className="grims-page">
            {/* KPIs */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {KPIS.map((k) => (
                <TiltCard key={k.label} className="grims-card rounded-[var(--radius-lg)] p-5" max={5}>
                  <div className="grims-label">{k.label}</div>
                  <div className="mt-1.5 flex items-end justify-between">
                    <span className="grims-stat-value text-[24px]" style={{ color: k.tone }}>{k.value}</span>
                    <span className="grims-badge text-emerald-700">{k.change}</span>
                  </div>
                </TiltCard>
              ))}
            </div>

            {/* Chart + recovery */}
            <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
              <div className="grims-card rounded-[var(--radius-lg)] p-6">
                <div className="grims-section-header !border-none !p-0">Monthly repayments</div>
                <div className="mt-5 flex h-40 items-end gap-2">
                  {[40, 58, 46, 72, 64, 88, 76, 100, 62, 84, 70, 92].map((h, i) => (
                    <span
                      key={i}
                      className="grims-grow-y flex-1 rounded-t-lg"
                      style={{ height: `${h}%`, background: i === 11 ? "linear-gradient(#E2C17E,#B8974B)" : "var(--grims-navy)", opacity: i === 11 ? 1 : 0.8, ["--d" as string]: `${i * 50}ms` }}
                    />
                  ))}
                </div>
              </div>
              <div className="grims-card flex flex-col items-center justify-center rounded-[var(--radius-lg)] p-6 text-center">
                <svg viewBox="0 0 100 100" className="h-28 w-28">
                  <circle cx="50" cy="50" r="38" fill="none" stroke="rgba(15,23,42,.08)" strokeWidth="14" />
                  <circle
                    cx="50" cy="50" r="38" fill="none" stroke="#B8974B" strokeWidth="14" strokeLinecap="round"
                    strokeDasharray="221 239" transform="rotate(-90 50 50)"
                  />
                  <text x="50" y="56" textAnchor="middle" fontSize="20" fontWeight="800">94%</text>
                </svg>
                <div className="mt-2 text-[13px] font-bold">Recovery rate</div>
                <div className="grims-label mt-1">Sample data</div>
              </div>
            </div>

            {/* Loans table */}
            <div className="grims-card mt-5 overflow-hidden rounded-[var(--radius-lg)]">
              <div className="grims-section-header">
                Recent loans
                <span className="grims-badge ml-auto">{LOANS.length} shown</span>
              </div>
              <div className="overflow-x-auto">
                <table className="grims-table w-full">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Office</th>
                      <th>Product</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Progress</th>
                    </tr>
                  </thead>
                  <tbody>
                    {LOANS.map((l) => (
                      <tr key={l.client}>
                        <td className="font-semibold">{l.client}</td>
                        <td>{l.office}</td>
                        <td>{l.product}</td>
                        <td className="tabular-nums">{l.amount}</td>
                        <td>
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${STATUS_STYLE[l.status]}`}>{l.status}</span>
                        </td>
                        <td style={{ minWidth: 120 }}>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10">
                            <div className="h-full rounded-full bg-[var(--grims-navy)]" style={{ width: `${l.progress}%` }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="mt-6 flex flex-col items-center gap-3 rounded-[var(--radius-lg)] border-2 border-dashed border-[var(--grims-border-strong)] p-6 text-center">
              <p className="text-[13.5px] text-[var(--grims-ink-secondary)]">
                This is a static preview — buttons here don't save anything. Your own workspace gets real data,
                real staff accounts and real approval chains from day one.
              </p>
              <Link href="/signup" className="grims-btn-primary !px-6 !py-3">
                Start your workspace <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
          )}
        </div>
      </div>
    </main>
  );
}

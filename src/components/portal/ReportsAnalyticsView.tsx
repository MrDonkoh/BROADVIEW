"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BarChart3, CloudUpload, HardDrive, Loader2, RefreshCw } from "lucide-react";
import { AreaChart, Donut, GroupedBars, Gauge, PALETTE } from "@/components/ui/charts";

type Row = { name: string; loans: number; active: number; inArrears: number; disbursed: number; repayable: number; paid: number; outstanding: number; arrears: number; recoveryRate: number | null; par: number | null };
type Data = {
  asAt: string;
  dataAsAt: string;
  offices: Array<{ id: string; label: string }>;
  totals: Row;
  status: Record<string, number>;
  aging: Array<{ label: string; loans: number; amount: number }>;
  byOffice: Row[];
  byProduct: Row[];
  byOfficer: Row[];
  monthly: Array<{ key: string; label: string; amount: number; count: number }>;
  collections: { thisMonth: number; thisMonthCount: number; lastMonth: number; ytd: number; receiptsInGrims: number };
  expired: { loans: number; outstanding: number };
  dataQuality: { noPhone: number; noGps: number; unassigned: number; noOfficer: number; total: number };
  topArrears: Array<{ loanNumber: string; clientName: string; office: string; product: string; officer: string; arrears: number; outstanding: number; lastPaymentDate: string | null }>;
};

const ghs = (n: number) => `GH₵ ${Math.round(n).toLocaleString("en-GH")}`;
const ghsShort = (n: number) => (Math.abs(n) >= 1e6 ? `GH₵ ${(n / 1e6).toFixed(2)}M` : Math.abs(n) >= 1e3 ? `GH₵ ${(n / 1e3).toFixed(1)}K` : `GH₵ ${Math.round(n)}`);
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${(n * 100).toFixed(1)}%`);
const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—");

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <h3 className="mb-3 text-sm font-bold text-slate-900">{title}</h3>
      {children}
    </section>
  );
}

function Kpi({ label, value, sub, tone = "default" }: { label: string; value: string; sub?: string; tone?: "default" | "good" | "warn" | "bad" }) {
  const color = tone === "good" ? "text-emerald-700" : tone === "warn" ? "text-amber-700" : tone === "bad" ? "text-red-700" : "text-slate-900";
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-xl font-bold tabular-nums ${color}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function Bar({ value, max, color = "bg-slate-700" }: { value: number; max: number; color?: string }) {
  const w = max > 0 ? Math.max(value > 0 ? 2 : 0, (value / max) * 100) : 0;
  return (
    <div className="h-2.5 w-full rounded-sm bg-slate-100">
      <div className={`h-2.5 rounded-sm ${color}`} style={{ width: `${w}%` }} />
    </div>
  );
}

function rateTone(r: number | null, good = 0.8, ok = 0.5) {
  if (r === null) return "text-slate-400";
  return r >= good ? "text-emerald-700" : r >= ok ? "text-amber-700" : "text-red-700";
}
function parTone(r: number | null) {
  if (r === null) return "text-slate-400";
  return r <= 0.1 ? "text-emerald-700" : r <= 0.3 ? "text-amber-700" : "text-red-700";
}

function BreakdownTable({ rows, label }: { rows: Row[]; label: string }) {
  const maxOut = Math.max(...rows.map((r) => r.outstanding), 1);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <th className="py-2 pr-2">{label}</th>
            <th className="py-2 pr-2 text-right">Loans</th>
            <th className="py-2 pr-2 text-right">Active</th>
            <th className="py-2 pr-2 text-right">Disbursed</th>
            <th className="py-2 pr-2 text-right">Repaid</th>
            <th className="w-[22%] py-2 pr-2">Outstanding</th>
            <th className="py-2 pr-2 text-right">Arrears</th>
            <th className="py-2 pr-2 text-right">Recovery</th>
            <th className="py-2 text-right">PAR</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-b border-slate-100 last:border-0">
              <td className="py-2 pr-2 font-semibold text-slate-800">{r.name}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{r.loans.toLocaleString()}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{r.active.toLocaleString()}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{ghsShort(r.disbursed)}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{ghsShort(r.paid)}</td>
              <td className="py-2 pr-2">
                <div className="flex items-center gap-2">
                  <div className="flex-1"><Bar value={r.outstanding} max={maxOut} /></div>
                  <span className="w-20 text-right tabular-nums">{ghsShort(r.outstanding)}</span>
                </div>
              </td>
              <td className="py-2 pr-2 text-right tabular-nums text-red-700">{ghsShort(r.arrears)}</td>
              <td className={`py-2 pr-2 text-right font-semibold tabular-nums ${rateTone(r.recoveryRate)}`}>{pct(r.recoveryRate)}</td>
              <td className={`py-2 text-right font-semibold tabular-nums ${parTone(r.par)}`}>{pct(r.par)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Backup = { isAdmin: boolean; driveFound: boolean; lastBackupAt: string | null; lastBackupBytes: number | null; lastError: string | null; vaultMigration: { copied: number } | null };

function StorageStrip() {
  const [b, setB] = useState<Backup | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => { fetch("/api/system/backup", { cache: "no-store" }).then((r) => r.json()).then((j) => j.ok !== false && setB(j)).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);
  if (!b) return null;
  const run = async () => {
    setBusy(true); setMsg(null);
    try { const j = await (await fetch("/api/system/backup", { method: "POST" })).json(); setMsg(j.message); load(); } finally { setBusy(false); }
  };
  const ok = b.driveFound && !b.lastError;
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-xs ${ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
      <HardDrive className="h-4 w-4" />
      <span>
        {b.driveFound ? <>Documents are stored in <b>Google Drive › GRIMS Vault</b>. </> : <><b>Google Drive for desktop not found</b> — documents and data are only on this computer. </>}
        Last backup: <b>{b.lastBackupAt ? new Date(b.lastBackupAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "none yet"}</b>
        {b.lastBackupBytes ? ` (${(b.lastBackupBytes / 1048576).toFixed(1)} MB)` : ""}.
        {b.lastError ? <> <b>Problem:</b> {b.lastError}</> : null}
        {msg && !b.lastError ? ` ${msg}` : ""}
      </span>
      {b.isAdmin && b.driveFound && (
        <button onClick={run} disabled={busy} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-current/30 bg-white px-3 py-1.5 font-semibold disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudUpload className="h-4 w-4" />} Back up now
        </button>
      )}
    </div>
  );
}

export function ReportsAnalyticsView() {
  const [office, setOffice] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const r = await fetch(`/api/ledger/analytics${office ? `?officeId=${encodeURIComponent(office)}` : ""}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.message || "Could not load analytics.");
      setData(j);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load analytics.");
    } finally {
      setLoading(false);
    }
  }, [office]);
  useEffect(() => { load(); }, [load]);

  const t = data?.totals;
  const maxMonth = data ? Math.max(...data.monthly.map((m) => m.amount), 1) : 1;
  const maxAging = data ? Math.max(...data.aging.map((a) => a.amount), 1) : 1;
  const statusTotal = data ? Object.values(data.status).reduce((a, b) => a + b, 0) : 0;
  const change = data && data.collections.lastMonth > 0 ? (data.collections.thisMonth - data.collections.lastMonth) / data.collections.lastMonth : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <BarChart3 className="h-5 w-5 text-slate-700" />
        <div>
          <h2 className="text-sm font-bold text-slate-900">Regional Dashboard — Portfolio Overview</h2>
          <p className="text-xs text-slate-500">Live from the repayment ledger · as at {data ? new Date(data.asAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "…"} · opening balances from {data ? fmtDate(data.dataAsAt) : "…"}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <select value={office} onChange={(e) => setOffice(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs">
            <option value="">All offices (region)</option>
            {data?.offices.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh
          </button>
        </div>
      </div>

      <StorageStrip />
      {err && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{err}</div>}
      {!data && loading && <div className="flex items-center justify-center p-12 text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading the regional dashboard…</div>}

      {data && t && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Loans on book" value={t.loans.toLocaleString()} sub={`${t.active.toLocaleString()} still owing · ${(data.status.CLOSED || 0).toLocaleString()} fully paid`} />
            <Kpi label="Amount disbursed" value={ghsShort(t.disbursed)} sub={`Total repayable ${ghsShort(t.repayable)}`} />
            <Kpi label="Total repayments" value={ghsShort(t.paid)} sub={`${pct(t.repayable ? t.paid / t.repayable : null)} of total repayable`} tone="good" />
            <Kpi label="Outstanding balance" value={ghsShort(t.outstanding)} sub={ghs(t.outstanding)} />
            <Kpi label="Arrears" value={ghsShort(t.arrears)} sub={`${t.inArrears.toLocaleString()} loans in arrears`} tone="bad" />
            <Kpi label="Portfolio at risk (PAR)" value={pct(t.par)} sub="Outstanding of loans in arrears ÷ total outstanding" tone={t.par !== null && t.par > 0.3 ? "bad" : t.par !== null && t.par > 0.1 ? "warn" : "good"} />
            <Kpi label="Recovery rate" value={pct(t.recoveryRate)} sub="Paid ÷ amount due to date" tone={t.recoveryRate !== null && t.recoveryRate >= 0.8 ? "good" : t.recoveryRate !== null && t.recoveryRate >= 0.5 ? "warn" : "bad"} />
            <Kpi label="Monthly repayments received" value={ghsShort(data.collections.thisMonth)} sub={`${data.collections.thisMonthCount} ${data.collections.thisMonthCount === 1 ? "repayment" : "repayments"} this month · ${change === null ? "no data last month" : `${change >= 0 ? "▲" : "▼"} ${Math.abs(change * 100).toFixed(0)}% vs last month`}`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Repayments — last 12 months" className="lg:col-span-2">
              <div className="flex h-48 items-end gap-0.5 sm:gap-1.5">
                {data.monthly.map((m) => (
                  <div key={m.key} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={`${m.label}: ${ghs(m.amount)} (${m.count} payments)`}>
                    <div className="mb-1 text-[10px] tabular-nums text-slate-500 opacity-0 group-hover:opacity-100">{ghsShort(m.amount)}</div>
                    <div className="w-full rounded-t-sm bg-emerald-600" style={{ height: `${(m.amount / maxMonth) * 85}%`, minHeight: m.amount > 0 ? 2 : 0 }} />
                    <div className="mt-1 truncate text-[10px] text-slate-500"><span className="sm:hidden">{m.label.split(" ")[0].slice(0, 1)}</span><span className="hidden sm:inline">{m.label}</span></div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">Year to date: <b className="text-slate-800">{ghs(data.collections.ytd)}</b> · {data.collections.receiptsInGrims} receipts issued in GRIMS. Earlier months come from the Oct-2026 credit report import.</p>
            </Card>
            <Card title="Loan status">
              <div className="flex h-3 w-full overflow-hidden rounded-sm">
                {[["ACTIVE", "bg-emerald-600"], ["IN ARREARS", "bg-red-600"], ["CLOSED", "bg-slate-400"]].map(([k, c]) => (
                  <div key={k} className={c} style={{ width: `${statusTotal ? ((data.status[k] || 0) / statusTotal) * 100 : 0}%` }} />
                ))}
              </div>
              <ul className="mt-3 space-y-2 text-xs">
                {[["ACTIVE", "On schedule", "bg-emerald-600"], ["IN ARREARS", "In arrears", "bg-red-600"], ["CLOSED", "Fully paid", "bg-slate-400"]].map(([k, l, c]) => (
                  <li key={k} className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-sm ${c}`} />
                    <span className="flex-1 text-slate-700">{l}</span>
                    <span className="tabular-nums font-semibold">{(data.status[k] || 0).toLocaleString()}</span>
                    <span className="w-12 text-right tabular-nums text-slate-500">{pct(statusTotal ? (data.status[k] || 0) / statusTotal : null)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
                <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
                <b>{data.expired.loans.toLocaleString()}</b> loans have passed their expiry date and still owe <b>{ghs(data.expired.outstanding)}</b>.
              </div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Repayment trend (area)" className="lg:col-span-2">
              <AreaChart points={data.monthly.map((m) => ({ label: m.label, value: m.amount }))} fmt={ghsShort} />
            </Card>
            <Card title="Where the money stands">
              <div className="flex justify-center">
                <Donut size={176} centre={ghsShort(t.repayable)} sub="total repayable" data={[
                  { label: "Repaid", value: Math.max(t.paid, 0), color: "#3F8F83" },
                  { label: "Outstanding (current)", value: Math.max(t.outstanding - t.arrears, 0), color: "#B8974B" },
                  { label: "In arrears", value: Math.max(t.arrears, 0), color: "#C0473B" },
                ]} />
              </div>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Card title="Loans by status">
              <div className="flex justify-center">
                <Donut size={150} centre={t.loans.toLocaleString()} sub="loans" data={[
                  { label: "On schedule", value: data.status.ACTIVE || 0, color: "#3F8F83" },
                  { label: "In arrears", value: data.status["IN ARREARS"] || 0, color: "#C0473B" },
                  { label: "Fully paid", value: data.status.CLOSED || 0, color: "#9AA3AE" },
                ]} />
              </div>
            </Card>
            <Card title="Outstanding by product">
              <div className="flex justify-center">
                <Donut size={150} centre={ghsShort(t.outstanding)} sub="outstanding" data={data.byProduct.filter((r) => r.outstanding > 0).slice(0, 6).map((r, i) => ({ label: r.name, value: r.outstanding, color: PALETTE[i % PALETTE.length] }))} />
              </div>
            </Card>
            <Card title="Outstanding by office">
              <div className="flex justify-center">
                <Donut size={150} centre={String(data.byOffice.length)} sub="offices" data={data.byOffice.filter((r) => r.outstanding > 0).slice(0, 7).map((r, i) => ({ label: r.name, value: r.outstanding, color: PALETTE[i % PALETTE.length] }))} />
              </div>
            </Card>
            <Card title="Arrears by product">
              <div className="flex justify-center">
                <Donut size={150} centre={ghsShort(t.arrears)} sub="in arrears" data={data.byProduct.filter((r) => r.arrears > 0).slice(0, 6).map((r, i) => ({ label: r.name, value: r.arrears, color: PALETTE[(i + 2) % PALETTE.length] }))} />
              </div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Outstanding vs arrears — by office">
              <GroupedBars rows={data.byOffice.slice(0, 8).map((r) => ({ name: r.name, a: r.outstanding, b: r.arrears }))} aLabel="Outstanding" bLabel="Arrears" fmt={ghsShort} />
            </Card>
            <Card title="Arrears ageing (column view)">
              <div className="flex h-52 items-end gap-3">
                {data.aging.map((a, i) => (
                  <div key={a.label} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={`${a.label}: ${ghs(a.amount)} · ${a.loans} loans`}>
                    <div className="mb-1 text-[10px] font-semibold tabular-nums text-slate-600">{ghsShort(a.amount)}</div>
                    <div className="w-full rounded-t-lg transition-all group-hover:opacity-80" style={{ height: `${(a.amount / maxAging) * 78}%`, minHeight: a.amount > 0 ? 3 : 0, background: ["#B8974B", "#C77D5A", "#C0473B", "#8E2F27", "#5A1D18"][i % 5] }} />
                    <div className="mt-1.5 text-center text-[10px] leading-tight text-slate-500">{a.label}</div>
                    <div className="text-[10px] tabular-nums text-slate-400">{a.loans.toLocaleString()} loans</div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Headline health">
              <div className="grid grid-cols-3 gap-2">
                <Gauge value={t.recoveryRate} label="Recovery" color="#3F8F83" />
                <Gauge value={t.par === null ? null : 1 - t.par} label="Safe (1 − PAR)" color="#B8974B" />
                <Gauge value={t.repayable ? t.paid / t.repayable : null} label="Repaid" color="#0F2A4A" />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Gauge value={data.dataQuality.total ? 1 - data.dataQuality.noPhone / data.dataQuality.total : null} label="Phone captured" color="#5B7DB1" />
                <Gauge value={data.dataQuality.total ? 1 - data.dataQuality.noGps / data.dataQuality.total : null} label="GPS captured" color="#78805C" />
              </div>
            </Card>
            <Card title="Collections — month comparison">
              <ul className="space-y-4 text-xs">
                {[["Last month", data.collections.lastMonth, "bg-slate-400"], ["This month", data.collections.thisMonth, "bg-emerald-600"], ["Year to date", data.collections.ytd, "bg-[#0F2A4A]"]].map(([l, v, c]) => (
                  <li key={l as string}>
                    <div className="mb-1 flex justify-between"><span className="text-slate-700">{l as string}</span><b className="tabular-nums">{ghsShort(v as number)}</b></div>
                    <Bar value={v as number} max={Math.max(data.collections.ytd, data.collections.thisMonth, data.collections.lastMonth, 1)} color={c as string} />
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-slate-500">Year to date <b className="text-slate-800">{ghsShort(data.collections.ytd)}</b> · {change === null ? "no prior month to compare" : `${change >= 0 ? "up" : "down"} ${Math.abs(change * 100).toFixed(0)}% on last month`}</p>
            </Card>
            <Card title="Recovery rate by office">
              <ul className="space-y-2.5 text-xs">
                {[...data.byOffice].filter((r) => r.recoveryRate !== null).sort((a, b) => (b.recoveryRate || 0) - (a.recoveryRate || 0)).slice(0, 8).map((r) => (
                  <li key={r.name}>
                    <div className="mb-1 flex justify-between"><span className="truncate pr-2 text-slate-700">{r.name}</span><b className="tabular-nums">{pct(r.recoveryRate)}</b></div>
                    <Bar value={(r.recoveryRate || 0) * 100} max={100} color={(r.recoveryRate || 0) >= 0.8 ? "bg-emerald-600" : (r.recoveryRate || 0) >= 0.5 ? "bg-amber-500" : "bg-red-600"} />
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Portfolio at risk by office">
              <ul className="space-y-2.5 text-xs">
                {[...data.byOffice].filter((r) => r.par !== null).sort((a, b) => (b.par || 0) - (a.par || 0)).slice(0, 8).map((r) => (
                  <li key={r.name}>
                    <div className="mb-1 flex justify-between"><span className="truncate pr-2 text-slate-700">{r.name}</span><b className="tabular-nums">{pct(r.par)}</b></div>
                    <Bar value={(r.par || 0) * 100} max={100} color={(r.par || 0) > 0.3 ? "bg-red-600" : (r.par || 0) > 0.1 ? "bg-amber-500" : "bg-emerald-600"} />
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Credit officers — outstanding vs arrears (top 8)">
              <GroupedBars rows={data.byOfficer.slice(0, 8).map((r) => ({ name: r.name, a: r.outstanding, b: r.arrears }))} aLabel="Outstanding" bLabel="Arrears" fmt={ghsShort} />
            </Card>
          </div>

          <Card title="By district office">
            <BreakdownTable rows={data.byOffice} label="Office" />
          </Card>

          <div className="grid gap-4">
            <Card title="By product type">
              <BreakdownTable rows={data.byProduct} label="Product" />
            </Card>
            <Card title="Arrears ageing (how many instalments behind)">
              <ul className="space-y-3 text-xs">
                {data.aging.map((a) => (
                  <li key={a.label}>
                    <div className="mb-1 flex justify-between"><span className="text-slate-700">{a.label}</span><span className="tabular-nums"><b>{ghsShort(a.amount)}</b> · {a.loans.toLocaleString()} loans</span></div>
                    <Bar value={a.amount} max={maxAging} color="bg-red-600" />
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <Card title="Credit officers — largest portfolios (top 15 by outstanding)">
            <BreakdownTable rows={data.byOfficer} label="Credit officer" />
          </Card>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Top 10 accounts in arrears" className="lg:col-span-2">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                      <th className="py-2 pr-2">Client</th><th className="py-2 pr-2">Office</th><th className="py-2 pr-2">Officer</th>
                      <th className="py-2 pr-2 text-right">Arrears</th><th className="py-2 pr-2 text-right">Outstanding</th><th className="py-2 text-right">Last paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topArrears.map((r) => (
                      <tr key={r.loanNumber} className="border-b border-slate-100 last:border-0">
                        <td className="py-2 pr-2"><div className="font-semibold text-slate-800">{r.clientName}</div><div className="text-[11px] text-slate-500">{r.loanNumber} · {r.product}</div></td>
                        <td className="py-2 pr-2">{r.office}</td>
                        <td className="py-2 pr-2">{r.officer || "—"}</td>
                        <td className="py-2 pr-2 text-right font-semibold tabular-nums text-red-700">{ghs(r.arrears)}</td>
                        <td className="py-2 pr-2 text-right tabular-nums">{ghs(r.outstanding)}</td>
                        <td className="py-2 text-right">{fmtDate(r.lastPaymentDate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card title="Data to clean up">
              <ul className="space-y-2 text-xs">
                {[
                  ["Loans without a district office", data.dataQuality.unassigned],
                  ["Loans without a credit officer", data.dataQuality.noOfficer],
                  ["Clients without a phone number", data.dataQuality.noPhone],
                  ["Clients without GPS / address for maps", data.dataQuality.noGps],
                ].map(([l, n]) => (
                  <li key={l as string} className="flex items-center justify-between border-b border-slate-100 pb-2 last:border-0">
                    <span className="text-slate-700">{l}</span>
                    <span className={`font-semibold tabular-nums ${(n as number) > 0 ? "text-amber-700" : "text-emerald-700"}`}>{(n as number).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] text-slate-500">Fix these in Loan Management so reports and field visits are complete.</p>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

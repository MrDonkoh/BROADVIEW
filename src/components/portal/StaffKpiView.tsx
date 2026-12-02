"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, CheckCircle2, Download, Lock, MessageSquare, Pencil, RefreshCw, RotateCcw, Target, Users, X } from "lucide-react";
import { DEFAULT_MEASURES, type KpiMeasure, type KpiMeasureId } from "@/lib/shared/kpi-scorecard";

type Card = {
  name: string; loans: number; active: number; inArrears: number; disbursed: number; repayable: number; paid: number; outstanding: number;
  recoveryRate: number | null; par: number | null; repaidThisMonth: number; paymentsThisMonth: number; receiptsInGrims: number; scheduledMonthly: number;
  totalPayments: number; visitsThisMonth: number; recordKeepingPct: number | null; score: number | null; assessedWeight: number;
};
type OfficerKpi = { amount?: number; recordKeepingPct?: number; updatedByName: string; updatedAt: string };
type Data = {
  offices: Array<{ id: string; label: string }>;
  staff: { byCreditOfficer: Card[]; byAssignedTo: Card[]; month: string };
  months: Array<{ key: string; label: string }>;
  selectedMonth: string;
  kpiTargets: Record<string, OfficerKpi>;
  canEditKpiTargets: boolean;
  kpiMeasures: KpiMeasure[];
  kpiVisitTarget: number;
  canEditKpiSettings: boolean;
  frozen: { at: string; by: string } | null;
};

const ghs = (n: number) => `GH₵ ${Math.round(n).toLocaleString("en-GH")}`;
const ghsShort = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e6) return `GH₵ ${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `GH₵ ${(n / 1e3).toFixed(0)}k`;
  return `GH₵ ${Math.round(n)}`;
};
const pct = (n: number | null) => (n === null || n === undefined ? "—" : `${(n * 100).toFixed(1)}%`);

type ScoreCard = {
  name: string; score: number | null; repaidThisMonth: number; repayable: number; visitsThisMonth: number;
  par: number | null; recoveryRate: number | null; loans: number; active: number;
};
function KpiDashboard({ rows, monthLabel, visitTarget }: { rows: ScoreCard[]; monthLabel: string; visitTarget: number }) {
  const real = rows.filter((r) => r.name !== "Not assigned");
  const scored = real.filter((r) => r.score != null);
  const avgScore = scored.length ? Math.round(scored.reduce((s, r) => s + (r.score || 0), 0) / scored.length) : null;
  const meeting = scored.filter((r) => (r.score || 0) >= 80).length;
  const repaidMonth = real.reduce((s, r) => s + r.repaidThisMonth, 0);
  const visitsMonth = real.reduce((s, r) => s + r.visitsThisMonth, 0);
  const totalPortfolio = real.reduce((s, r) => s + r.repayable, 0);
  const top = [...scored].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 8);
  const scoreTone = (s: number) => (s >= 80 ? "bg-emerald-500" : s >= 60 ? "bg-amber-500" : "bg-red-500");

  const Tile = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 text-lg font-bold text-[#0A192F]">{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </div>
  );

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-4 shadow-xs">
      <div className="mb-3 text-xs font-bold uppercase tracking-wider text-[#0A192F]">Dashboard · {monthLabel}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="Officers" value={real.length.toLocaleString()} sub={`${scored.length} scored`} />
        <Tile label="Average score" value={avgScore == null ? "—" : String(avgScore)} sub="out of 100" />
        <Tile label="Meeting standard" value={scored.length ? `${meeting}/${scored.length}` : "—"} sub="score ≥ 80" />
        <Tile label="Repaid this month" value={ghsShort(repaidMonth)} sub={monthLabel} />
        <Tile label="Field visits" value={visitsMonth.toLocaleString()} sub={`target ${visitTarget}/officer`} />
        <Tile label="Total portfolio" value={ghsShort(totalPortfolio)} sub="principal + interest" />
      </div>
      {top.length > 0 && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Top officers by score</div>
          <div className="space-y-1.5">
            {top.map((r) => (
              <div key={r.name} className="flex items-center gap-2">
                <div className="w-40 shrink-0 truncate text-xs text-slate-700" title={r.name}>{r.name}</div>
                <div className="h-3 flex-1 overflow-hidden rounded bg-slate-100">
                  <div className={`h-full ${scoreTone(r.score || 0)}`} style={{ width: `${Math.max(2, r.score || 0)}%` }} />
                </div>
                <div className="w-10 shrink-0 text-right text-xs font-bold tabular-nums text-[#0A192F]">{r.score}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
const toneAbove = (v: number | null, good: number, warn: number) =>
  v == null ? "text-slate-400" : v >= good ? "text-emerald-700" : v >= warn ? "text-amber-600" : "text-red-700";

export function StaffKpiView({ crossOffice }: { crossOffice: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [officeId, setOfficeId] = useState("");
  const [month, setMonth] = useState("");
  const by = "byAssignedTo" as const;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editOfficer, setEditOfficer] = useState<{ name: string; field: "target" | "record"; value: string } | null>(null);
  const [editMeasure, setEditMeasure] = useState<{ id: KpiMeasureId; weight: string; target: string; visit: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (officeId) params.set("officeId", officeId);
      if (month) params.set("month", month);
      const qs = params.toString();
      const res = await fetch(`/api/ledger/analytics${qs ? `?${qs}` : ""}`, { cache: "no-store" });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.message || "Could not load staff figures.");
      setData(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load staff figures.");
    } finally {
      setLoading(false);
    }
  }, [officeId, month]);
  useEffect(() => { load(); }, [load]);

  const post = async (url: string, body: unknown) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.message || "Could not save.");
      setEditOfficer(null); setEditMeasure(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };
  const saveOfficer = (name: string, patch: { amount?: number | null; recordKeepingPct?: number | null }) => post("/api/ledger/kpi-target", { name, ...patch });
  const saveMeasure = (id: KpiMeasureId, patch: { weight?: number | null; target?: string | null; visitTarget?: number | null }) => post("/api/ledger/kpi-settings", { id, ...patch });

  const targets = data?.kpiTargets || {};
  const canEditTargets = !!data?.canEditKpiTargets;
  const canEditSettings = !!data?.canEditKpiSettings;
  const measures = data?.kpiMeasures || DEFAULT_MEASURES;
  const visitTarget = data?.kpiVisitTarget ?? 20;
  const totalWeight = measures.reduce((s, m) => s + m.weight, 0);
  const rows = data?.staff?.[by] || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 grims-card-flush p-5 shadow-xs">
        <div className="max-w-3xl">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Credit Officer Performance Scorecard</div>
          <h2 className="text-lg font-bold text-[#0A192F]">Staff Performance</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            The region&apos;s scorecard — eight measures, each with a monthly target and a weight.
            GRIMS scores seven of them automatically; record keeping is entered per officer. The monthly repayment target is
            filled in from each officer&apos;s schedule and can be adjusted. {canEditSettings ? "Click the pencils to retune weights, targets and each officer's figures." : "Weights and targets are set by management."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data && (
            <select value={month || data.selectedMonth} onChange={(e) => setMonth(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-2 text-xs" title="Month the scorecard reports on">
              {data.months.slice().reverse().map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          )}
          {crossOffice && data && (
            <select value={officeId} onChange={(e) => setOfficeId(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-2 text-xs">
              <option value="">All offices (region)</option>
              {data.offices.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          )}
          {data && ["xlsx", "pdf"].map((f) => (
            <a key={f} href={`/api/ledger/kpi-export?format=${f}&month=${encodeURIComponent(month || data.selectedMonth)}${officeId ? `&officeId=${encodeURIComponent(officeId)}` : ""}`}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50" title={`Download the scorecard as ${f === "xlsx" ? "Excel" : "PDF"}`}>
              <Download className="h-3.5 w-3.5" /> {f === "xlsx" ? "Excel" : "PDF"}
            </a>
          ))}
          <button type="button" onClick={load} className="cursor-pointer rounded border border-slate-300 p-2" title="Refresh"><RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /></button>
        </div>
      </div>

      {data?.frozen && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span><b>{data.staff.month} is frozen.</b> These are the figures as they stood when {data.frozen.by} reviewed the month on {new Date(data.frozen.at).toLocaleDateString("en-GB", { dateStyle: "medium" })}. Later ledger changes don&apos;t alter them.</span>
        </div>
      )}

      {rows.length > 0 && <KpiDashboard rows={rows} monthLabel={data?.staff.month || ""} visitTarget={visitTarget} />}

      {error && <div className="rounded border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</div>}

      <div className="grims-card">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-[#0A192F]">
          <Target className="h-4 w-4 text-[#C5A059]" /> Measures, targets &amp; weights
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] uppercase text-slate-600">
                <th className="px-5 py-2.5">Measure</th><th className="px-3">How it is measured</th><th className="px-3">Monthly target</th><th className="px-3">In GRIMS</th><th className="px-5 text-right">Weight</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {measures.map((m) => {
                const isEditing = editMeasure?.id === m.id;
                return (
                  <tr key={m.id} className="align-top">
                    <td className="px-5 py-2 font-semibold text-slate-900">{m.measure}</td>
                    <td className="px-3 py-2 text-slate-700">{m.formula}</td>
                    <td className="px-3 py-2 text-slate-700">
                      {isEditing ? (
                        <div className="space-y-1.5">
                          <textarea value={editMeasure!.target} onChange={(e) => setEditMeasure({ ...editMeasure!, target: e.target.value })} rows={2} className="w-full min-w-[200px] rounded border border-slate-300 px-2 py-1 text-xs" />
                          {m.id === "client_visits" && (
                            <label className="flex items-center gap-1 text-[11px] text-slate-600">Visit target:
                              <input type="number" min="0" value={editMeasure!.visit} onChange={(e) => setEditMeasure({ ...editMeasure!, visit: e.target.value })} className="w-16 rounded border border-slate-300 px-1.5 py-0.5 text-xs" /> / month
                            </label>
                          )}
                        </div>
                      ) : m.target}
                    </td>
                    <td className="px-3 whitespace-nowrap">
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${m.kind === "auto" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-sky-200 bg-sky-50 text-sky-700"}`}>{m.kind === "auto" ? "AUTO-MEASURED" : "ENTERED"}</span>
                    </td>
                    <td className="px-5 whitespace-nowrap text-right">
                      {isEditing ? (
                        <span className="inline-flex items-center justify-end gap-1">
                          <input type="number" min="0" max="100" value={editMeasure!.weight} onChange={(e) => setEditMeasure({ ...editMeasure!, weight: e.target.value })} className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right text-xs" />%
                          <button disabled={saving} onClick={() => saveMeasure(m.id, { weight: Number(editMeasure!.weight) || 0, target: editMeasure!.target, ...(m.id === "client_visits" ? { visitTarget: Number(editMeasure!.visit) || 0 } : {}) })} title="Save" className="rounded p-1 text-emerald-700 hover:bg-emerald-50"><Check className="h-3.5 w-3.5" /></button>
                          <button disabled={saving} onClick={() => saveMeasure(m.id, { weight: null, target: null, ...(m.id === "client_visits" ? { visitTarget: null } : {}) })} title="Reset to recommended" className="rounded p-1 text-slate-500 hover:bg-slate-100"><RotateCcw className="h-3.5 w-3.5" /></button>
                          <button disabled={saving} onClick={() => setEditMeasure(null)} title="Cancel" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-3.5 w-3.5" /></button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-end gap-1.5 font-semibold tabular-nums text-slate-900">
                          {m.weight}%
                          {canEditSettings && <button onClick={() => setEditMeasure({ id: m.id, weight: String(m.weight), target: m.target, visit: String(visitTarget) })} title="Edit weight & target" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Pencil className="h-3 w-3" /></button>}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-slate-50 font-bold text-[#0A192F]">
                <td className="px-5 py-2" colSpan={4}>Total weight{totalWeight !== 100 ? " — should be 100%" : ""}</td>
                <td className={`px-5 py-2 text-right tabular-nums ${totalWeight === 100 ? "" : "text-red-700"}`}>{totalWeight}%</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="grims-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0A192F]"><Users className="h-4 w-4 text-[#C5A059]" /> Scorecard{data ? ` · ${data.staff.month}` : ""}</h3>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">By staff assigned (&ldquo;Assigned to&rdquo;)</span>
        </div>
        {!rows.length && !loading && <p className="px-5 py-8 text-center text-sm text-slate-600">No loans to show for this selection.</p>}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] uppercase text-slate-600">
                  <th className="px-5 py-2.5">Staff</th><th className="px-3 text-right">Loans</th><th className="px-3 text-right">Repaid this month</th>
                  <th className="px-3 text-right">Monthly target</th><th className="px-3 text-right">vs target</th><th className="px-3 text-right">Recovery</th><th className="px-3 text-right">At risk</th>
                  <th className="px-3 text-right">Fully repaid</th><th className="px-3 text-right">GRIMS receipts</th><th className="px-3 text-right">Visits</th><th className="px-3 text-right">Record keeping</th><th className="px-5 text-right">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const over = targets[r.name];
                  const effTarget = over?.amount != null ? over.amount : r.scheduledMonthly;
                  const vsTarget = effTarget > 0 ? r.repaidThisMonth / effTarget : null;
                  const editable = canEditTargets && r.name !== "Not assigned";
                  const editingT = editOfficer?.name === r.name && editOfficer.field === "target";
                  const editingR = editOfficer?.name === r.name && editOfficer.field === "record";
                  const visitRatio = visitTarget > 0 ? r.visitsThisMonth / visitTarget : null;
                  return (
                    <tr key={r.name} className="hover:bg-slate-50">
                      <td className="px-5 py-2 font-semibold text-slate-900">{r.name}</td>
                      <td className="px-3 text-right">{r.loans.toLocaleString()}</td>
                      <td className="px-3 text-right whitespace-nowrap">{ghs(r.repaidThisMonth)}{r.paymentsThisMonth ? ` (${r.paymentsThisMonth})` : ""}</td>
                      <td className="px-3 text-right whitespace-nowrap">
                        {editingT ? (
                          <span className="inline-flex items-center justify-end gap-1">
                            <span className="text-slate-400">GH₵</span>
                            <input autoFocus type="number" min="0" step="1" value={editOfficer!.value} onChange={(e) => setEditOfficer({ name: r.name, field: "target", value: e.target.value })} className="w-24 rounded border border-slate-300 px-1.5 py-1 text-right text-xs" />
                            <button disabled={saving} onClick={() => saveOfficer(r.name, { amount: Number(editOfficer!.value) || 0 })} title="Save target" className="rounded p-1 text-emerald-700 hover:bg-emerald-50"><Check className="h-3.5 w-3.5" /></button>
                            {over?.amount != null && <button disabled={saving} onClick={() => saveOfficer(r.name, { amount: null })} title="Reset to the automatic figure" className="rounded p-1 text-slate-500 hover:bg-slate-100"><RotateCcw className="h-3.5 w-3.5" /></button>}
                            <button disabled={saving} onClick={() => setEditOfficer(null)} title="Cancel" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-3.5 w-3.5" /></button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-end gap-1.5">
                            <span>{effTarget > 0 ? ghs(effTarget) : "—"}</span>
                            <span className={`text-[9px] font-bold uppercase ${over?.amount != null ? "text-[#C5A059]" : "text-slate-400"}`} title={over?.amount != null ? `Set by ${over.updatedByName}` : "Automatic, from the repayment schedule"}>{over?.amount != null ? "set" : "auto"}</span>
                            {editable && <button onClick={() => setEditOfficer({ name: r.name, field: "target", value: String(Math.round(effTarget)) })} title="Set monthly target" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Pencil className="h-3 w-3" /></button>}
                          </span>
                        )}
                      </td>
                      <td className={`px-3 text-right font-semibold ${toneAbove(vsTarget, 0.9, 0.7)}`} title="Target: at least 90% of the monthly target">{pct(vsTarget)}</td>
                      <td className={`px-3 text-right font-semibold ${toneAbove(r.recoveryRate, 0.9, 0.75)}`} title="Target: at least 90%">{pct(r.recoveryRate)}</td>
                      <td className={`px-3 text-right font-semibold ${r.par == null ? "text-slate-400" : r.par <= 0.1 ? "text-emerald-700" : r.par <= 0.2 ? "text-amber-600" : "text-red-700"}`} title="Target: not more than 10%">{pct(r.par)}</td>
                      <td className="px-3 text-right">{(r.loans - r.active).toLocaleString()}</td>
                      <td className="px-3 text-right">{r.receiptsInGrims.toLocaleString()}</td>
                      <td className={`px-3 text-right font-semibold ${toneAbove(visitRatio, 1, 0.5)}`} title={`Target: ${visitTarget} field-verified visits this month`}>{r.visitsThisMonth}/{visitTarget}</td>
                      <td className="px-3 text-right whitespace-nowrap">
                        {editingR ? (
                          <span className="inline-flex items-center justify-end gap-1">
                            <input autoFocus type="number" min="0" max="100" value={editOfficer!.value} onChange={(e) => setEditOfficer({ name: r.name, field: "record", value: e.target.value })} className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right text-xs" />%
                            <button disabled={saving} onClick={() => saveOfficer(r.name, { recordKeepingPct: Number(editOfficer!.value) || 0 })} title="Save" className="rounded p-1 text-emerald-700 hover:bg-emerald-50"><Check className="h-3.5 w-3.5" /></button>
                            {r.recordKeepingPct != null && <button disabled={saving} onClick={() => saveOfficer(r.name, { recordKeepingPct: null })} title="Clear" className="rounded p-1 text-slate-500 hover:bg-slate-100"><RotateCcw className="h-3.5 w-3.5" /></button>}
                            <button disabled={saving} onClick={() => setEditOfficer(null)} title="Cancel" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-3.5 w-3.5" /></button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-end gap-1.5">
                            <span className={r.recordKeepingPct == null ? "text-slate-400" : toneAbove(r.recordKeepingPct / 100, 0.9, 0.7)}>{r.recordKeepingPct == null ? "—" : `${r.recordKeepingPct}%`}</span>
                            {editable && <button onClick={() => setEditOfficer({ name: r.name, field: "record", value: r.recordKeepingPct == null ? "" : String(r.recordKeepingPct) })} title="Enter record-keeping compliance" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Pencil className="h-3 w-3" /></button>}
                          </span>
                        )}
                      </td>
                      <td className="px-5 text-right">
                        {r.score == null ? <span className="text-slate-400">—</span> : (
                          <span className={`font-bold tabular-nums ${r.score >= 80 ? "text-emerald-700" : r.score >= 60 ? "text-amber-600" : "text-red-700"}`} title={r.assessedWeight < 100 ? `${r.assessedWeight}% of the scorecard assessed (record keeping not entered)` : "All eight measures assessed"}>
                            {r.score}{r.assessedWeight < 100 ? "*" : ""}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500">
          Score is the weighted average of the measures GRIMS can assess (full marks at or above target, proportional below).
          A <b>*</b> means some weight isn&apos;t assessed yet — enter the officer&apos;s record keeping to complete it. The monthly
          target shows &ldquo;auto&rdquo; (from the schedule) or &ldquo;set&rdquo; (by management). &ldquo;Staff assigned&rdquo; is
          the E-Tool Ledger&apos;s &ldquo;Assigned to&rdquo; column; loans marked REPAYMENT COMPLETED there are grouped under that label.
        </p>
      </div>

      {data && <KpiNotes month={data.selectedMonth} monthLabel={data.staff.month} onChanged={load} />}
    </div>
  );
}

type KpiNote = { id: string; officerName: string | null; body: string; authorName: string; authorRole: string; createdAt: string };
type KpiReview = { reviewedByName: string; reviewedAt: string };
function KpiNotes({ month, monthLabel, onChanged }: { month: string; monthLabel: string; onChanged: () => void }) {
  const [canReopen, setCanReopen] = useState(false);
  const [notes, setNotes] = useState<KpiNote[]>([]);
  const [review, setReview] = useState<KpiReview | null>(null);
  const [canComment, setCanComment] = useState(false);
  const [body, setBody] = useState("");
  const [about, setAbout] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!month) return;
    try {
      const r = await fetch(`/api/ledger/kpi-notes?month=${encodeURIComponent(month)}`, { cache: "no-store" });
      const d = await r.json();
      if (r.ok && d.ok) { setNotes(d.notes); setReview(d.review); setCanComment(d.canComment); setCanReopen(!!d.canReopen); }
    } catch { /* ignore */ }
  }, [month]);
  useEffect(() => { load(); }, [load]);

  const send = async (payload: object, clear?: () => void) => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/ledger/kpi-notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month, ...payload }) });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.message || "Could not save.");
      clear?.(); await load(); onChanged();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save."); } finally { setBusy(false); }
  };
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="grims-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0A192F]"><MessageSquare className="h-4 w-4 text-[#C5A059]" /> Monitoring notes · {monthLabel}</h3>
        {review ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800"><CheckCircle2 className="h-3.5 w-3.5" /> Reviewed &amp; frozen by {review.reviewedByName} · {when(review.reviewedAt)}</span>
        ) : canComment ? (
          <button disabled={busy} onClick={() => { if (window.confirm(`Review ${monthLabel} and freeze its figures? Later ledger changes won't alter them.`)) send({ action: "review" }); }} className="rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Review &amp; freeze month</button>
        ) : <span className="text-[11px] text-slate-400">Not yet reviewed</span>}
        {review && canReopen && (
          <button disabled={busy} onClick={() => { if (window.confirm(`Reopen ${monthLabel}? Its frozen figures are discarded and it goes back to live figures until reviewed again.`)) send({ action: "unfreeze" }); }} className="text-[11px] font-semibold text-slate-500 underline disabled:opacity-50">Reopen month</button>
        )}
      </div>
      {err && <div className="mx-5 mt-3 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">{err}</div>}
      {canComment && (
        <div className="space-y-2 border-b border-slate-100 p-5">
          <input value={about} onChange={(e) => setAbout(e.target.value)} placeholder="About (optional) — an officer's name, or leave blank for the whole month" className="w-full rounded border border-slate-300 px-3 py-2 text-xs" />
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder="Add a monitoring note…" className="w-full rounded border border-slate-300 px-3 py-2 text-xs" />
          <div className="flex justify-end">
            <button disabled={busy || !body.trim()} onClick={() => send({ officerName: about || null, body }, () => { setBody(""); setAbout(""); })} className="inline-flex items-center gap-1.5 rounded bg-[#0A192F] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"><Check className="h-3.5 w-3.5" /> Add note</button>
          </div>
        </div>
      )}
      <div className="divide-y divide-slate-100">
        {notes.length === 0 && <p className="px-5 py-6 text-center text-xs text-slate-500">No monitoring notes for {monthLabel} yet.</p>}
        {notes.map((n) => (
          <div key={n.id} className="px-5 py-3">
            <div className="text-xs text-slate-800">{n.body}</div>
            <div className="mt-1 text-[11px] text-slate-500">{n.authorName} · {n.authorRole.replace(/_/g, " ")}{n.officerName ? ` · about ${n.officerName}` : ""} · {when(n.createdAt)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

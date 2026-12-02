/** Regional analytics for the Reports & Analytics dashboard, computed live from the repayment ledger. */
import type { SessionUser } from "@/types/database";
import { computeLedgerLoan, officeLabel, OFFICE_LABELS, type LedgerLoan } from "@/lib/shared/ledger";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";
import { canViewLedgerLoan, loadLedger } from "./ledger-store";
import { loadKpiTargets, canSetKpiTargets } from "./kpi-targets";
import { loadKpiScorecard, canEditKpiSettings } from "./kpi-settings";
import type { KpiMeasureId } from "@/lib/shared/kpi-scorecard";
import { canReadAllLedgerOffices } from "@/lib/server/rbac";
import { getFrozenScope, saveFrozenMonth, frozenMonthKeys } from "./kpi-snapshots";

type Agg = { loans: number; active: number; inArrears: number; disbursed: number; repayable: number; paid: number; outstanding: number; grossOutstanding: number; overpaid: number; overpaidLoans: number; arrears: number; due: number; paidAgainstDue: number; parOutstanding: number; scheduledMonthly: number; dueForSettlement: number; settledOfDue: number };
const emptyAgg = (): Agg => ({ loans: 0, active: 0, inArrears: 0, disbursed: 0, repayable: 0, paid: 0, outstanding: 0, grossOutstanding: 0, overpaid: 0, overpaidLoans: 0, arrears: 0, due: 0, paidAgainstDue: 0, parOutstanding: 0, scheduledMonthly: 0, dueForSettlement: 0, settledOfDue: 0 });
const r2 = (n: number) => Math.round(n * 100) / 100;
const finish = (a: Agg) => ({
  ...(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, r2(v)])) as Agg),
  recoveryRate: a.due > 0 ? a.paidAgainstDue / a.due : null,
  // PAR is measured against the gross outstanding portfolio (positive balances only), so
  // loans paid past their total can't shrink the denominator and push PAR above 100%.
  par: a.grossOutstanding > 0 ? Math.min(1, a.parOutstanding / a.grossOutstanding) : null,
});

export function buildLedgerAnalytics(user: SessionUser, officeFilter?: string | null, monthKey?: string | null, opts?: { ignoreFrozen?: boolean }) {
  const s = loadLedger();
  const asAt = new Date();
  // Vehicle loans stay out of every report until their data has been loaded and checked.
  const loans = s.loans.filter((l) => l.productCode !== "VEHICLE" && canViewLedgerLoan(user, l) && (!officeFilter || (officeFilter === "UNASSIGNED" ? !l.officeId : l.officeId === officeFilter)));
  const nums = new Set(loans.map((l) => l.loanNumber));
  const payments = s.payments.filter((p) => nums.has(p.loanNumber) && p.reviewStatus !== "REJECTED");
  const byLoan = new Map<string, typeof payments>();
  for (const p of payments) { const a = byLoan.get(p.loanNumber) || []; a.push(p); byLoan.set(p.loanNumber, a); }

  const total = emptyAgg();
  const office = new Map<string, Agg>(), product = new Map<string, Agg>(), officer = new Map<string, Agg>(), assignee = new Map<string, Agg>();
  const officerOf = (l: LedgerLoan) => (l.creditOfficer || "").trim() || "Not assigned";
  const assigneeOf = (l: LedgerLoan) => (l.assignedTo || "").trim() || "Not assigned";
  const status = { ACTIVE: 0, "IN ARREARS": 0, CLOSED: 0 } as Record<string, number>;
  const aging = [
    { label: "Under 1 instalment", min: 0, max: 1, loans: 0, amount: 0 },
    { label: "1–3 instalments", min: 1, max: 3, loans: 0, amount: 0 },
    { label: "3–6 instalments", min: 3, max: 6, loans: 0, amount: 0 },
    { label: "6–12 instalments", min: 6, max: 12, loans: 0, amount: 0 },
    { label: "Over 12 instalments", min: 12, max: Infinity, loans: 0, amount: 0 },
    { label: "No repayment schedule", min: NaN, max: NaN, loans: 0, amount: 0 },
  ];
  const noSchedule = aging[aging.length - 1];
  let expiredOwing = 0, expiredOwingAmount = 0, noPhone = 0, noGps = 0, unassigned = 0, noOfficer = 0;
  const worst: Array<{ loanNumber: string; clientName: string; office: string; product: string; officer: string; arrears: number; outstanding: number; lastPaymentDate: string | null }> = [];
  const add = (m: Map<string, Agg>, k: string) => { if (!m.has(k)) m.set(k, emptyAgg()); return m.get(k)!; };
  const productName = (c: string) => DEFAULT_LOAN_PRODUCTS.find((p) => p.code === c)?.name || c;

  for (const l of loans as LedgerLoan[]) {
    const c = computeLedgerLoan(l, byLoan.get(l.loanNumber) || [], asAt);
    const owing = c.outstanding > 0.5;
    const inArr = (c.arrears ?? 0) > 0.5;
    const targets = [total, add(office, officeLabel(l.officeId)), add(product, productName(l.productCode)), add(officer, officerOf(l)), add(assignee, assigneeOf(l))];
    for (const a of targets) {
      a.loans++;
      if (owing) a.active++;
      if (inArr) { a.inArrears++; a.parOutstanding += Math.max(0, c.outstanding); }
      a.disbursed += Number(l.loanAmount) || 0;
      a.repayable += c.totalRepayable;
      a.paid += c.totalPaid;
      // Net, as the E-Tool Ledger totals it: a loan paid past its total lowers the figure.
      a.outstanding += c.outstanding;
      a.grossOutstanding += Math.max(0, c.outstanding);
      if (c.outstanding < -0.5) { a.overpaid += -c.outstanding; a.overpaidLoans++; }
      a.arrears += c.arrears ?? 0;
      // The schedule-based monthly target: the instalment due this month on each owing, scheduled loan.
      if (owing && c.instalment) a.scheduledMonthly += c.instalment;
      // Loans due for final settlement (term has ended) and how many of those are fully settled.
      if (c.expiryDate && new Date(c.expiryDate) < asAt) { a.dueForSettlement++; if (c.status === "CLOSED") a.settledOfDue++; }
      if (c.amountDue) { a.due += c.amountDue; a.paidAgainstDue += Math.min(c.totalPaid, c.amountDue); }
    }
    status[c.status] = (status[c.status] || 0) + 1;
    if (inArr) {
      if (c.instalment) {
        const n = (c.arrears ?? 0) / c.instalment;
        const b = aging.find((x) => n >= x.min && n < x.max)!;
        b.loans++; b.amount += c.arrears ?? 0;
      } else {
        // Owing loans with no repayment schedule are overdue in full but have no instalment
        // size to age by, so they sit in their own row (region decision, 12-Nov-2026).
        noSchedule.loans++; noSchedule.amount += c.arrears ?? 0;
      }
    }
    if (owing && c.expiryDate && new Date(c.expiryDate) < asAt) { expiredOwing++; expiredOwingAmount += c.outstanding; }
    if (!l.phone) noPhone++;
    if (!l.gpsAddress && l.gpsLat == null) noGps++;
    if (!l.officeId) unassigned++;
    if (!l.creditOfficer) noOfficer++;
    if (inArr) worst.push({ loanNumber: l.loanNumber, clientName: l.clientName, office: officeLabel(l.officeId), product: productName(l.productCode), officer: l.creditOfficer || "", arrears: r2(c.arrears ?? 0), outstanding: r2(c.outstanding), lastPaymentDate: c.lastPaymentDate });
  }

  // collections by month (last 12 months)
  const months: Array<{ key: string; label: string; amount: number; count: number }> = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(asAt.getUTCFullYear(), asAt.getUTCMonth() - i, 1));
    months.push({ key: d.toISOString().slice(0, 7), label: d.toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }), amount: 0, count: 0 });
  }
  const mIdx = new Map(months.map((m, i) => [m.key, i]));
  for (const p of payments) {
    const i = mIdx.get(p.paymentDate.slice(0, 7));
    if (i !== undefined) { months[i].amount += p.amount; months[i].count++; }
  }
  const thisMonth = months[11], lastMonth = months[10];
  // The month the scorecard reports on (its repayments, visits and receipts). Defaults to the current month.
  const sel = (monthKey && months.find((m) => m.key === monthKey)) || thisMonth;
  const ytd = payments.filter((p) => p.paymentDate.slice(0, 4) === String(asAt.getUTCFullYear())).reduce((a, p) => a + p.amount, 0);
  const recordedInGrims = payments.filter((p) => !p.id.startsWith("pay-import-"));

  // Staff scorecards: what each officer brought in this month, and the receipts they issued in GRIMS.
  const loanByNumber = new Map(loans.map((l) => [l.loanNumber, l]));
  type MonthRow = { repaidThisMonth: number; paymentsThisMonth: number; receiptsInGrims: number; totalPayments: number; visitLoans: Set<string> };
  const monthBy = (nameOf: (l: LedgerLoan) => string) => {
    const m = new Map<string, MonthRow>();
    for (const p of payments) {
      const l = loanByNumber.get(p.loanNumber);
      if (!l) continue;
      const k = nameOf(l);
      const row = m.get(k) || { repaidThisMonth: 0, paymentsThisMonth: 0, receiptsInGrims: 0, totalPayments: 0, visitLoans: new Set<string>() };
      row.totalPayments++;
      if (p.paymentDate.slice(0, 7) === sel.key) {
        row.repaidThisMonth += p.amount; row.paymentsThisMonth++;
        // A field-verified visit: a payment collected in the field this month, GPS-stamped or marked a field visit.
        const isVisit = (p.gpsLat != null && p.gpsLng != null) || p.collectedAt === "FIELD_VISIT";
        if (isVisit) row.visitLoans.add(p.loanNumber);
      }
      if (!p.id.startsWith("pay-import-")) row.receiptsInGrims++;
      m.set(k, row);
    }
    return m;
  };

  const { measures: kpiMeasures, visitTarget } = loadKpiScorecard();
  const officerKpi = loadKpiTargets();
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

  const scorecards = (m: Map<string, Agg>, nameOf: (l: LedgerLoan) => string) => {
    const month = monthBy(nameOf);
    return [...m.entries()]
      .map(([name, a]) => {
        const fa = finish(a);
        const x = month.get(name) || { repaidThisMonth: 0, paymentsThisMonth: 0, receiptsInGrims: 0, totalPayments: 0, visitLoans: new Set<string>() };
        const visitsThisMonth = x.visitLoans.size;
        const over = officerKpi[name];
        const effTarget = over?.amount != null ? over.amount : a.scheduledMonthly;
        const recordKeepingPct = over?.recordKeepingPct;

        // Attainment per measure, 0–1, or null when GRIMS has nothing to score it on.
        const attain: Record<KpiMeasureId, number | null> = {
          portfolio_managed: a.loans > 0 ? 1 : null,
          repayments_month: effTarget > 0 ? clamp01((x.repaidThisMonth / effTarget) / 0.9) : null,
          recovery_rate: fa.recoveryRate == null ? null : clamp01(fa.recoveryRate / 0.9),
          par: fa.par == null ? null : fa.par <= 0.1 ? 1 : clamp01(1 - (fa.par - 0.1) / 0.1),
          loans_fully_repaid: a.dueForSettlement > 0 ? clamp01((a.settledOfDue / a.dueForSettlement) / 0.9) : null,
          receipts_grims: x.totalPayments > 0 ? clamp01(x.receiptsInGrims / x.totalPayments) : null,
          client_visits: visitTarget > 0 ? clamp01(visitsThisMonth / visitTarget) : null,
          record_keeping: recordKeepingPct == null ? null : clamp01(recordKeepingPct / 100),
        };
        let ws = 0, wsum = 0;
        for (const meas of kpiMeasures) { const at = attain[meas.id]; if (at == null) continue; ws += meas.weight * at; wsum += meas.weight; }
        const score = wsum > 0 ? Math.round((ws / wsum) * 100) : null;

        return {
          name, ...fa,
          repaidThisMonth: r2(x.repaidThisMonth), paymentsThisMonth: x.paymentsThisMonth, receiptsInGrims: x.receiptsInGrims,
          totalPayments: x.totalPayments, visitsThisMonth,
          recordKeepingPct: recordKeepingPct ?? null,
          score, assessedWeight: Math.round(wsum),
        };
      })
      .sort((a, b) => (b.repayable as number) - (a.repayable as number));
  };

  const mapOut = (m: Map<string, Agg>, order?: string[]) =>
    [...m.entries()]
      .map(([name, a]) => ({ name, ...finish(a) }))
      .sort((a, b) => (order ? order.indexOf(a.name) - order.indexOf(b.name) : (b.outstanding as number) - (a.outstanding as number)));

  const out = {
    asAt: asAt.toISOString(),
    dataAsAt: s.asAt,
    officeFilter: officeFilter || null,
    offices: [...Object.entries(OFFICE_LABELS).map(([id, label]) => ({ id, label })), { id: "UNASSIGNED", label: "UNASSIGNED" }],
    totals: finish(total),
    status,
    aging: aging.map((a) => ({ label: a.label, loans: a.loans, amount: r2(a.amount) })),
    byOffice: mapOut(office, [...Object.values(OFFICE_LABELS), "UNASSIGNED"]),
    byProduct: mapOut(product),
    byOfficer: mapOut(officer).slice(0, 15),
    staff: { byCreditOfficer: scorecards(officer, officerOf), byAssignedTo: scorecards(assignee, assigneeOf), month: sel.label },
    months: months.map((m) => ({ key: m.key, label: m.label })),
    selectedMonth: sel.key,
    kpiTargets: loadKpiTargets(),
    canEditKpiTargets: canSetKpiTargets(user),
    kpiMeasures,
    kpiVisitTarget: visitTarget,
    canEditKpiSettings: canEditKpiSettings(user),
    monthly: months.map((m) => ({ ...m, amount: r2(m.amount) })),
    collections: { thisMonth: r2(thisMonth.amount), thisMonthCount: thisMonth.count, lastMonth: r2(lastMonth.amount), ytd: r2(ytd), receiptsInGrims: recordedInGrims.length },
    expired: { loans: expiredOwing, outstanding: r2(expiredOwingAmount) },
    dataQuality: { noPhone, noGps, unassigned, noOfficer, total: loans.length },
    topArrears: worst.sort((a, b) => b.arrears - a.arrears).slice(0, 10),
    frozen: null as null | { at: string; by: string },
    frozenMonths: [] as string[],
  };
  out.frozenMonths = frozenMonthKeys();

  // A reviewed month is frozen: show the figures as they stood when it was reviewed, not today's recalculation.
  if (!opts?.ignoreFrozen) {
    const scopeKey = canReadAllLedgerOffices(user) ? officeFilter || "ALL" : user.officeId;
    const f = getFrozenScope(sel.key, scopeKey);
    if (f) {
      const sc = f.scope as { staff: typeof out.staff; kpiTargets: typeof out.kpiTargets; kpiMeasures: typeof out.kpiMeasures; kpiVisitTarget: number };
      out.staff = sc.staff; out.kpiTargets = sc.kpiTargets; out.kpiMeasures = sc.kpiMeasures; out.kpiVisitTarget = sc.kpiVisitTarget;
      out.canEditKpiTargets = false; out.canEditKpiSettings = false;
      out.frozen = { at: f.info.frozenAt, by: f.info.frozenByName };
    }
  }
  return out;
}

/** Freeze a month's scorecard for the whole region and for each office, as of now. */
export function freezeKpiMonth(user: SessionUser, month: string) {
  const actor = { ...user, role: "SYSTEM_ADMIN", status: "ACTIVE", isRegionalAuthorizer: false, authorizerSlot: null } as SessionUser;
  const scopes: Record<string, { staff: unknown; kpiTargets: unknown; kpiMeasures: unknown; kpiVisitTarget: number }> = {};
  for (const key of ["ALL", ...Object.keys(OFFICE_LABELS), "UNASSIGNED"]) {
    const a = buildLedgerAnalytics(actor, key === "ALL" ? null : key, month, { ignoreFrozen: true });
    if (a.selectedMonth !== month) return { ok: false as const, message: "That month isn't available." };
    scopes[key] = { staff: a.staff, kpiTargets: a.kpiTargets, kpiMeasures: a.kpiMeasures, kpiVisitTarget: a.kpiVisitTarget };
  }
  saveFrozenMonth(month, { frozenAt: new Date().toISOString(), frozenByUid: user.uid, frozenByName: user.fullName, scopes });
  return { ok: true as const };
}

/** Tools the assistant can call. Every data tool runs as the signed-in person, so it can only ever return what they may see. */
import type { SessionUser } from "@/types/database";
import { buildLedgerAnalytics } from "./ledger-analytics";
import { getLoanDetail, listLoansForUser } from "./ledger-store";
import { canViewStaffKpis } from "@/lib/server/rbac";
import { ai } from "@/lib/gemini";

/** Safe calculator: numbers, + - * / ^ %, parentheses and a few functions. No eval. */
export function calculate(expr: string): { ok: true; result: number } | { ok: false; error: string } {
  const src = String(expr || "").replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/GH[₵S]\s*/gi, "").replace(/×/g, "*").replace(/÷/g, "/").replace(/(\d)\s*%\s*of\s*/gi, "($1/100)*");
  let i = 0;
  const ws = () => { while (src[i] === " ") i++; };
  const fn: Record<string, (...a: number[]) => number> = {
    sqrt: Math.sqrt, abs: Math.abs, round: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d, floor: Math.floor, ceil: Math.ceil,
    min: Math.min, max: Math.max, sum: (...a) => a.reduce((p, c) => p + c, 0), avg: (...a) => a.reduce((p, c) => p + c, 0) / a.length,
    pow: Math.pow, ln: Math.log, log10: Math.log10,
    // pmt(ratePerPeriod, periods, principal) — level instalment
    pmt: (r, n, pv) => (r === 0 ? pv / n : (pv * r) / (1 - Math.pow(1 + r, -n))),
  };
  function args(): number[] { const a: number[] = []; ws(); if (src[i] === ")") { i++; return a; } for (;;) { a.push(expr_()); ws(); if (src[i] === ",") { i++; continue; } if (src[i] === ")") { i++; return a; } throw new Error("Missing )"); } }
  function atom(): number {
    ws();
    if (src[i] === "(") { i++; const v = expr_(); ws(); if (src[i] !== ")") throw new Error("Missing )"); i++; return v; }
    if (src[i] === "-") { i++; return -atom(); }
    if (src[i] === "+") { i++; return atom(); }
    const num = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) { i += num[0].length; return parseFloat(num[0]); }
    const id = /^[a-z_][a-z0-9_]*/i.exec(src.slice(i));
    if (id) {
      const name = id[0].toLowerCase(); i += name.length; ws();
      if (name === "pi") return Math.PI;
      if (name === "e") return Math.E;
      if (src[i] === "(" && fn[name]) { i++; return fn[name](...args()); }
    }
    throw new Error(`Can't read the expression near "${src.slice(i, i + 8)}"`);
  }
  function pow_(): number { const b = atom(); ws(); if (src[i] === "^") { i++; return Math.pow(b, pow_()); } return b; }
  function term(): number { let v = pow_(); for (;;) { ws(); const c = src[i]; if (c === "*") { i++; v *= pow_(); } else if (c === "/") { i++; v /= pow_(); } else if (c === "%") { i++; v %= pow_(); } else return v; } }
  function expr_(): number { let v = term(); for (;;) { ws(); const c = src[i]; if (c === "+") { i++; v += term(); } else if (c === "-") { i++; v -= term(); } else return v; } }
  try {
    if (src.length > 400) throw new Error("Expression too long");
    const v = expr_(); ws();
    if (i < src.length) throw new Error(`Unexpected "${src[i]}"`);
    if (!Number.isFinite(v)) throw new Error("Result is not a finite number");
    return { ok: true, result: Math.round(v * 1e8) / 1e8 };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Could not calculate." }; }
}

const r0 = (n: unknown) => (typeof n === "number" ? Math.round(n) : n);
const pctv = (n: unknown) => (typeof n === "number" ? `${(n * 100).toFixed(1)}%` : null);

export const TOOL_DECLARATIONS = [
  { name: "calculate", description: "Do arithmetic exactly. Use for ANY calculation (totals, percentages, interest, instalments, conversions). Supports + - * / ^ %, parentheses, sqrt, round(x,d), min, max, sum, avg, pmt(rate,n,principal).", parameters: { type: "object", properties: { expression: { type: "string", description: "e.g. (52000/60000)*100 or 1250*16.2" } }, required: ["expression"] } },
  { name: "portfolio_summary", description: "Live portfolio figures for the offices this user may see: loans, disbursed, outstanding, arrears, PAR, recovery rate, status counts, arrears ageing, by office / product / credit officer, this month's collections. Optionally for one office.", parameters: { type: "object", properties: { officeId: { type: "string", description: "Optional office id such as DIST-A, REG-HQ" } } } },
  { name: "find_loans", description: "Search loans this user may see by loan number, client name, location or asset number. Returns up to 8 with balance and status. Optionally filter by status (ACTIVE, IN ARREARS, CLOSED).", parameters: { type: "object", properties: { query: { type: "string" }, status: { type: "string" } } } },
  { name: "loan_detail", description: "One loan's figures and its recent repayments, by exact loan number.", parameters: { type: "object", properties: { loanNumber: { type: "string" } }, required: ["loanNumber"] } },
  { name: "staff_scorecard", description: "Credit officer performance scorecard (by Assigned To) for a month, if this user is allowed to see staff KPIs. month is YYYY-MM, default current.", parameters: { type: "object", properties: { month: { type: "string" } } } },
  { name: "exchange_rate", description: "Current foreign-exchange rate between two currencies (ISO codes such as USD, GHS, EUR, GBP, NGN), optionally converting an amount. Prefer this over web_search for currency questions.", parameters: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, amount: { type: "number" } }, required: ["from", "to"] } },
  { name: "web_search", description: "Search the live internet for current information (exchange rates, news, regulations, prices, general knowledge). Never include client names, phone numbers, loan numbers or any GRIMS-internal data in the query.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
] as const;

const fxCache = new Map<string, { at: number; rate: number; asOf: string; source: string }>();
async function getJson(url: string) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try { const r = await fetch(url, { signal: ctl.signal, cache: "no-store" }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } finally { clearTimeout(t); }
}
/** Live exchange rate from free public sources (no API key); cached for 30 minutes. */
async function fxRate(from: string, to: string) {
  const key = `${from}>${to}`; const hit = fxCache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit;
  let out: { rate: number; asOf: string; source: string } | null = null;
  try {
    const j = await getJson(`https://open.er-api.com/v6/latest/${from}`);
    const rate = j?.rates?.[to];
    if (j?.result === "success" && typeof rate === "number") out = { rate, asOf: String(j.time_last_update_utc || ""), source: "open.er-api.com" };
  } catch { /* try the next source */ }
  if (!out) {
    const j = await getJson(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${from.toLowerCase()}.json`);
    const rate = j?.[from.toLowerCase()]?.[to.toLowerCase()];
    if (typeof rate === "number") out = { rate, asOf: String(j.date || ""), source: "currency-api (jsDelivr)" };
  }
  if (!out) throw new Error("No rate source answered.");
  const v = { at: Date.now(), ...out }; fxCache.set(key, v); return v;
}

/** Strip anything that looks like a private identifier before a query leaves the system. */
const scrub = (q: string) => q.replace(/\b\d{7,}\b/g, "").replace(/\b[A-Z]{2,5}[-/]?[A-Z]*\d{3,}[\w/-]*\b/g, "").slice(0, 300);

export async function runTool(user: SessionUser, name: string, a: Record<string, unknown>): Promise<{ result: unknown; label: string; sources?: { title: string; uri: string }[] }> {
  switch (name) {
    case "calculate": {
      const r = calculate(String(a.expression || ""));
      return { result: r, label: "Calculated" };
    }
    case "portfolio_summary": {
      const x = buildLedgerAnalytics(user, a.officeId ? String(a.officeId) : null);
      const t = x.totals;
      return {
        label: "Checked live portfolio data",
        result: {
          asAt: x.asAt, scopeNote: "Figures cover only the offices this user can see.",
          totals: { loans: t.loans, disbursed: r0(t.disbursed), totalRepayable: r0(t.repayable), paid: r0(t.paid), outstanding: r0(t.outstanding), arrears: r0(t.arrears), loansInArrears: t.inArrears, par: pctv(t.par), recoveryRate: pctv(t.recoveryRate) },
          status: x.status, aging: x.aging,
          byOffice: x.byOffice.map((o) => ({ office: o.name, loans: o.loans, outstanding: r0(o.outstanding), arrears: r0(o.arrears), par: pctv(o.par) })),
          byProduct: x.byProduct.slice(0, 8).map((o) => ({ product: o.name, loans: o.loans, outstanding: r0(o.outstanding), arrears: r0(o.arrears) })),
          byCreditOfficer: x.byOfficer.slice(0, 10).map((o) => ({ officer: o.name, loans: o.loans, outstanding: r0(o.outstanding), arrears: r0(o.arrears), par: pctv(o.par) })),
          collections: x.collections,
          topArrears: x.topArrears.slice(0, 5),
        },
      };
    }
    case "find_loans": {
      // Vehicle loans stay out until their data has been verified (same rule as every report).
      const r0all = listLoansForUser(user, { q: String(a.query || ""), status: a.status ? String(a.status).toUpperCase() : null, limit: 100000 });
      const items = r0all.items.filter(({ loan }) => loan.productCode !== "VEHICLE");
      const sum = items.reduce((p, { computed }) => ({ outstanding: p.outstanding + computed.outstanding, arrears: p.arrears + (computed.arrears ?? 0), inArrears: p.inArrears + (computed.status === "IN ARREARS" ? 1 : 0) }), { outstanding: 0, arrears: 0, inArrears: 0 });
      const r = { total: items.length, items: items.slice(0, 8), summary: sum };
      return {
        label: "Searched loans",
        result: { matches: r.total, shown: r.items.map(({ loan, computed }) => ({ loanNumber: loan.loanNumber, client: loan.clientName, office: loan.officeId, creditOfficer: loan.creditOfficer, product: loan.productCode, loanAmount: loan.loanAmount, totalRepayable: r0(computed.totalRepayable), paid: r0(computed.totalPaid), outstanding: r0(computed.outstanding), arrears: r0(computed.arrears ?? 0), status: computed.status })), summary: { outstanding: r0(r.summary.outstanding), arrears: r0(r.summary.arrears), inArrears: r.summary.inArrears } },
      };
    }
    case "loan_detail": {
      const d = getLoanDetail(user, String(a.loanNumber || "").trim());
      if (!d || d.loan.productCode === "VEHICLE") return { label: "Looked up a loan", result: { error: "No such loan in the offices you can see." } };
      return {
        label: "Looked up a loan",
        result: { loanNumber: d.loan.loanNumber, client: d.loan.clientName, office: d.loan.officeId, creditOfficer: d.loan.creditOfficer, loanAmount: d.loan.loanAmount, disbursed: d.loan.disbursementDate, tenureMonths: d.loan.tenureMonths, frequency: d.loan.frequency, totalRepayable: r0(d.computed.totalRepayable), paid: r0(d.computed.totalPaid), outstanding: r0(d.computed.outstanding), arrears: r0(d.computed.arrears ?? 0), status: d.computed.status, recentPayments: d.payments.slice(-6).map((p) => ({ date: p.paymentDate, amount: p.amount, receipt: p.receiptNumber })) },
      };
    }
    case "staff_scorecard": {
      if (!canViewStaffKpis(user)) return { label: "Checked permissions", result: { error: "This person's role does not include the staff scorecard." } };
      const x = buildLedgerAnalytics(user, null, a.month ? String(a.month) : null);
      return { label: "Read the staff scorecard", result: { month: x.staff.month, frozen: !!x.frozen, visitTarget: x.kpiVisitTarget, officers: x.staff.byAssignedTo.slice(0, 25).map((o) => ({ name: o.name, loans: o.loans, repaidThisMonth: r0(o.repaidThisMonth), recoveryRate: pctv(o.recoveryRate), par: pctv(o.par), visits: o.visitsThisMonth, score: o.score, assessedWeight: o.assessedWeight })) } };
    }
    case "exchange_rate": {
      const from = String(a.from || "").trim().toUpperCase().replace("GHC", "GHS"), to = String(a.to || "").trim().toUpperCase().replace("GHC", "GHS");
      if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return { label: "Checked exchange rates", result: { error: "Use three-letter currency codes, e.g. USD and GHS." } };
      try {
        const r = await fxRate(from, to);
        const amt = typeof a.amount === "number" && Number.isFinite(a.amount) ? a.amount : null;
        return { label: "Checked live exchange rates", result: { from, to, rate: r.rate, asOf: r.asOf, source: r.source, note: "Mid-market reference rate, not a bank's buying/selling rate.", ...(amt != null ? { amount: amt, converted: Math.round(amt * r.rate * 100) / 100 } : {}) } };
      } catch (e) {
        return { label: "A lookup failed", result: { error: `Couldn't fetch a live rate (${e instanceof Error ? e.message : "error"}). Tell the user to check the Bank of Ghana for the official rate.` } };
      }
    }
    case "web_search": {
      const q = scrub(String(a.query || ""));
      if (!q.trim()) return { label: "Searched the web", result: { error: "Empty query." } };
      const models = [...new Set([process.env.GEMINI_ASSISTANT_MODEL || "gemini-3.8-flash", "gemini-3.6-flash"])];
      let r: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let lastErr = "";
      for (const model of models) {
        try {
          r = await ai.models.generateContent({
            model, contents: q,
            config: { tools: [{ googleSearch: {} }], systemInstruction: "Answer factually and briefly with current information. Include the date of figures where relevant.", temperature: 0.2 },
          });
          break;
        } catch (e) {
          lastErr = e instanceof Error ? e.message : String(e);
          console.error(`[assistant] web_search failed on ${model}:`, lastErr.slice(0, 500));
        }
      }
      if (!r) return { label: "A lookup failed", result: { error: `The web search service returned an error (${lastErr.replace(/\s+/g, " ").slice(0, 160)}). Tell the user the live lookup is unavailable right now and that the administrator can check the server log.` } };
      type Chunk = { web?: { uri?: string; title?: string } };
      const chunks = ((r.candidates?.[0]?.groundingMetadata as { groundingChunks?: Chunk[] } | undefined)?.groundingChunks || []).filter((c) => c.web?.uri);
      const sources = chunks.slice(0, 4).map((c) => ({ title: c.web?.title || c.web?.uri || "Source", uri: c.web!.uri! }));
      return { label: "Searched the web", result: { answer: r.text || "No result.", retrievedAt: new Date().toISOString() }, sources };
    }
    default:
      return { label: "Unknown tool", result: { error: "Unknown tool." } };
  }
}

"use client";

import { useState } from "react";

interface JournalEntryRow {
  date: string;
  loanId: string;
  loanNumber: string;
  description: string;
  debitAccount: string;
  creditAccount: string;
  amountGhs: number;
}

interface TrialBalanceRow {
  account: string;
  debitGhs: number;
  creditGhs: number;
  balanceGhs: number;
}

interface GlResponse {
  ok: boolean;
  entries: JournalEntryRow[];
  trialBalance: TrialBalanceRow[];
  incomeStatement: { interestIncomeGhs: number; badDebtExpenseGhs: number };
  message?: string;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function GeneralLedgerWorkspace() {
  const [asAt, setAsAt] = useState(todayIso());
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [data, setData] = useState<GlResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function buildParams() {
    const sp = new URLSearchParams();
    if (asAt) sp.set("asAt", asAt);
    if (periodFrom) sp.set("periodFrom", periodFrom);
    if (periodTo) sp.set("periodTo", periodTo);
    return sp;
  }

  async function load() {
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/ledger/gl?${buildParams().toString()}`);
    const json = (await res.json()) as GlResponse;
    if (!json.ok) {
      setError(json.message || "Could not load the general ledger.");
      setData(null);
    } else {
      setData(json);
    }
    setLoading(false);
  }

  function exportHref() {
    return `/api/ledger/gl/export?${buildParams().toString()}`;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      <div className="grims-card" style={{ padding: "1rem", display: "flex", gap: "1rem", alignItems: "flex-end", flexWrap: "wrap" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", fontSize: "0.85rem" }}>
          As at
          <input
            type="date"
            value={asAt}
            onChange={(e) => setAsAt(e.target.value)}
            style={{ padding: "0.5rem 0.7rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", fontSize: "0.85rem" }}>
          Period from (optional)
          <input
            type="date"
            value={periodFrom}
            onChange={(e) => setPeriodFrom(e.target.value)}
            style={{ padding: "0.5rem 0.7rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", fontSize: "0.85rem" }}>
          Period to (optional)
          <input
            type="date"
            value={periodTo}
            onChange={(e) => setPeriodTo(e.target.value)}
            style={{ padding: "0.5rem 0.7rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
          />
        </label>
        <button className="grims-btn-primary" onClick={load} disabled={loading}>
          {loading ? "Loading…" : "Load"}
        </button>
        <a className="grims-btn-ghost" href={exportHref()}>
          Export XLSX
        </a>
      </div>

      {error && (
        <div
          style={{
            background: "var(--grims-gold-muted)",
            border: "1px solid var(--grims-border)",
            borderRadius: "var(--radius-sm)",
            padding: "0.6rem 0.9rem",
            fontSize: "0.85rem",
          }}
        >
          {error}
        </div>
      )}

      {data && (
        <>
          <section>
            <h2 style={{ fontSize: "1.1rem", fontWeight: 600, marginBottom: "0.5rem" }}>Income statement</h2>
            <div className="grims-card-flush" style={{ overflow: "auto" }}>
              <table className="grims-table" style={{ width: "100%" }}>
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Amount GHS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Interest income</td>
                    <td>GH₵{data.incomeStatement.interestIncomeGhs.toFixed(2)}</td>
                  </tr>
                  <tr>
                    <td>Bad debt expense</td>
                    <td>GH₵{data.incomeStatement.badDebtExpenseGhs.toFixed(2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 style={{ fontSize: "1.1rem", fontWeight: 600, marginBottom: "0.5rem" }}>Trial balance</h2>
            <div className="grims-card-flush" style={{ overflow: "auto" }}>
              <table className="grims-table" style={{ width: "100%" }}>
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Debit GHS</th>
                    <th>Credit GHS</th>
                    <th>Balance GHS</th>
                  </tr>
                </thead>
                <tbody>
                  {data.trialBalance.map((row) => (
                    <tr key={row.account}>
                      <td>{row.account}</td>
                      <td>GH₵{row.debitGhs.toFixed(2)}</td>
                      <td>GH₵{row.creditGhs.toFixed(2)}</td>
                      <td>GH₵{row.balanceGhs.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 style={{ fontSize: "1.1rem", fontWeight: 600, marginBottom: "0.5rem" }}>Journal entries ({data.entries.length})</h2>
            <div className="grims-card-flush" style={{ overflow: "auto", maxHeight: "32rem" }}>
              <table className="grims-table" style={{ width: "100%" }}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Loan number</th>
                    <th>Description</th>
                    <th>Debit account</th>
                    <th>Credit account</th>
                    <th>Amount GHS</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.length === 0 && (
                    <tr>
                      <td colSpan={6}>No journal entries for this selection.</td>
                    </tr>
                  )}
                  {data.entries.map((e, i) => (
                    <tr key={`${e.loanId}-${i}`}>
                      <td>{new Date(e.date).toISOString().slice(0, 10)}</td>
                      <td>{e.loanNumber}</td>
                      <td>{e.description}</td>
                      <td>{e.debitAccount}</td>
                      <td>{e.creditAccount}</td>
                      <td>GH₵{e.amountGhs.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

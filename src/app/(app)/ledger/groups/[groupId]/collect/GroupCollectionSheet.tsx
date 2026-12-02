"use client";

import { useEffect, useState } from "react";

interface Member {
  loan: { id: string; loanNumber: string };
  client: { id: string; fullName: string; phone: string };
  computed: { outstandingGhs: number };
}

interface RowResult {
  loanId: string;
  ok: boolean;
  message?: string;
}

export function GroupCollectionSheet({ groupId }: { groupId: string }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [groupName, setGroupName] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [methods, setMethods] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, RowResult>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const res = await fetch(`/api/ledger/bulk-collection?groupId=${encodeURIComponent(groupId)}`);
      const json = await res.json();
      if (!json.ok) {
        setError(json.message || "Could not load this group.");
        setLoading(false);
        return;
      }
      setGroupName(json.group?.groupName || "");
      setMembers(json.members);
      setLoading(false);
    })();
  }, [groupId]);

  async function submit() {
    if (!members) return;
    setSubmitting(true);
    setError(null);
    const rows = members
      .filter((m) => Number(amounts[m.loan.id]) > 0)
      .map((m) => ({
        loanId: m.loan.id,
        amountGhs: Number(amounts[m.loan.id]),
        method: methods[m.loan.id] || "CASH",
      }));
    if (!rows.length) {
      setError("Enter at least one collection amount.");
      setSubmitting(false);
      return;
    }
    const res = await fetch("/api/ledger/bulk-collection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId, rows }),
    });
    const json = await res.json();
    setSubmitting(false);
    if (!json.ok) {
      setError(json.message || "Could not submit the collection sheet.");
      return;
    }
    const byLoan: Record<string, RowResult> = {};
    for (const r of json.results as RowResult[]) byLoan[r.loanId] = r;
    setResults(byLoan);
  }

  if (loading) return <p>Loading…</p>;
  if (error && !members) return <p style={{ color: "var(--grims-danger)" }}>{error}</p>;
  if (!members || members.length === 0) return <p>No disbursed loans found for this group.</p>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div className="grims-label">{groupName}</div>
      {error && <div style={{ color: "var(--grims-danger)" }}>{error}</div>}
      <div className="grims-card-flush" style={{ overflow: "auto" }}>
        <table className="grims-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th>Member</th>
              <th>Loan #</th>
              <th>Outstanding</th>
              <th>Amount collected</th>
              <th>Method</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const r = results[m.loan.id];
              return (
                <tr key={m.loan.id}>
                  <td>{m.client.fullName}</td>
                  <td>{m.loan.loanNumber}</td>
                  <td>GH₵{m.computed.outstandingGhs.toFixed(2)}</td>
                  <td>
                    <input
                      type="number"
                      value={amounts[m.loan.id] || ""}
                      onChange={(e) => setAmounts((a) => ({ ...a, [m.loan.id]: e.target.value }))}
                      style={{ width: 110, padding: "0.4rem 0.6rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
                    />
                  </td>
                  <td>
                    <select
                      value={methods[m.loan.id] || "CASH"}
                      onChange={(e) => setMethods((a) => ({ ...a, [m.loan.id]: e.target.value }))}
                      style={{ padding: "0.4rem 0.6rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
                    >
                      <option value="CASH">Cash</option>
                      <option value="BANK_DEPOSIT">Bank deposit</option>
                      <option value="CHEQUE">Cheque</option>
                    </select>
                  </td>
                  <td>
                    {r ? (
                      <span style={{ color: r.ok ? "var(--grims-success)" : "var(--grims-danger)" }}>
                        {r.ok ? "Posted" : r.message}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button className="grims-btn-primary" onClick={submit} disabled={submitting} style={{ alignSelf: "flex-start" }}>
        {submitting ? "Submitting…" : "Submit collection sheet"}
      </button>
    </div>
  );
}

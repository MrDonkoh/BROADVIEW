"use client";

import { useEffect, useState } from "react";

interface LoanRow {
  loan: { id: string; loanNumber: string; status: string; principalAmountGhs: string; tenureMonths: number };
  client: { id: string; fullName: string; phone: string };
  product: { id: string; productName: string };
  office: { id: string; officeName: string };
  computed: { outstandingGhs: number; totalRepayableGhs: number; totalPaidGhs: number; arrearsGhs: number; status: string };
}

interface ListResponse {
  ok: boolean;
  items: LoanRow[];
  total: number;
  summary: { loans: number; outstanding: number; arrears: number; inArrears: number; closed: number };
  message?: string;
}

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: "var(--grims-success)",
  IN_ARREARS: "var(--grims-danger)",
  CLOSED: "var(--grims-ink-tertiary)",
  APPLIED: "var(--grims-info)",
  PENDING_AUTHORIZATION: "var(--grims-gold)",
  APPROVED: "var(--grims-info)",
  DISBURSED: "var(--grims-success)",
  WRITTEN_OFF: "var(--grims-warning)",
};

// Mirrors ROLE_PERMISSIONS in src/lib/tenant/staff.ts — the server is the
// real enforcement point (updateLoanStatus() in src/lib/tenant/ledger.ts
// re-checks every one of these), so these lists exist only to decide which
// buttons to show and must be kept in sync by hand if that matrix changes.
const CAN_REVIEW_LOAN_ORIGINATION_ROLES = ["SYSTEM_ADMIN", "DISTRICT_ADMIN", "REGIONAL_AUTHORIZER"];
const CAN_AUTHORIZE_LOAN_ORIGINATION_ROLES = ["SYSTEM_ADMIN", "REGIONAL_AUTHORIZER"];
const CAN_EDIT_LOANS_ROLES = ["SYSTEM_ADMIN", "REGIONAL_AUTHORIZER", "DISTRICT_ADMIN", "ACCOUNTS_OFFICER", "DISTRICT_OFFICER", "FIELD_OFFICER"];

export function LedgerWorkspace({ currentUserRole }: { currentUserRole: string }) {
  const [data, setData] = useState<ListResponse | null>(null);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<LoanRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  async function load() {
    setLoading(true);
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    const res = await fetch(`/api/ledger/loans?${sp.toString()}`);
    const json = (await res.json()) as ListResponse;
    setData(json);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    await load();
  }

  async function recordPayment(loan: LoanRow, form: { amountGhs: number; method: string; momoReference?: string }) {
    const res = await fetch("/api/ledger/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        loanId: loan.loan.id,
        amountGhs: form.amountGhs,
        method: form.method,
        momoReference: form.momoReference || null,
        officerSignatureRef: "on-file",
      }),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not record the payment.");
      return;
    }
    setNotice(`Receipt ${json.receipt.receiptNumber} issued — balance now GH₵${json.computed.outstandingGhs.toFixed(2)}.`);
    setSelected(null);
    await load();
  }

  async function transitionLoanStatus(loan: LoanRow, status: string) {
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[loan.loan.id];
      return next;
    });
    const res = await fetch("/api/ledger/loan", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: loan.loan.id, status }),
    });
    const json = await res.json();
    if (!json.ok) {
      setRowErrors((prev) => ({ ...prev, [loan.loan.id]: json.message || "That change could not be made." }));
      return;
    }
    await load();
  }

  async function chargeMobileMoney(loan: LoanRow, form: { amountGhs: number; provider: string; phone: string }) {
    const res = await fetch("/api/ledger/mobile-money/charge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ loanId: loan.loan.id, amountGhs: form.amountGhs, provider: form.provider, phone: form.phone }),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not start the mobile money charge.");
      return;
    }
    setNotice(
      json.paystack?.display_text ||
        "Mobile money charge started — ask the client to approve it on their phone. The receipt will post automatically once Paystack confirms."
    );
    setSelected(null);
    await load();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      {data?.summary && (
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <StatCard label="Loans" value={String(data.summary.loans)} />
          <StatCard label="Outstanding" value={`GH₵${data.summary.outstanding.toFixed(2)}`} />
          <StatCard label="Arrears" value={`GH₵${data.summary.arrears.toFixed(2)}`} tone="var(--grims-danger)" />
          <StatCard label="In arrears" value={String(data.summary.inArrears)} />
          <StatCard label="Closed" value={String(data.summary.closed)} />
        </div>
      )}

      {notice && (
        <div
          style={{
            background: "var(--grims-gold-muted)",
            border: "1px solid var(--grims-border)",
            borderRadius: "var(--radius-sm)",
            padding: "0.6rem 0.9rem",
            fontSize: "0.85rem",
          }}
        >
          {notice}
        </div>
      )}

      <form onSubmit={onSearchSubmit} style={{ display: "flex", gap: "0.5rem" }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by loan number, client or phone"
          style={{ flex: 1, padding: "0.55rem 0.8rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
        />
        <button className="grims-btn-primary" type="submit">
          Search
        </button>
      </form>

      <div className="grims-card-flush" style={{ overflow: "auto" }}>
        <table className="grims-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th>Loan #</th>
              <th>Client</th>
              <th>Product</th>
              <th>Office</th>
              <th>Status</th>
              <th>Outstanding</th>
              <th>Arrears</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={8}>Loading…</td>
              </tr>
            )}
            {!loading && data?.items.length === 0 && (
              <tr>
                <td colSpan={8}>No loans found.</td>
              </tr>
            )}
            {data?.items.map((row) => (
              <tr key={row.loan.id}>
                <td>{row.loan.loanNumber}</td>
                <td>{row.client.fullName}</td>
                <td>{row.product.productName}</td>
                <td>{row.office.officeName}</td>
                <td>
                  <span style={{ color: STATUS_COLORS[row.computed.status] || "var(--grims-ink)", fontWeight: 600 }}>
                    {row.computed.status.replace("_", " ")}
                  </span>
                </td>
                <td>GH₵{row.computed.outstandingGhs.toFixed(2)}</td>
                <td>GH₵{row.computed.arrearsGhs.toFixed(2)}</td>
                <td>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                    <div style={{ display: "flex", gap: "0.4rem" }}>
                      {row.loan.status === "APPLIED" && CAN_REVIEW_LOAN_ORIGINATION_ROLES.includes(currentUserRole) && (
                        <button className="grims-btn-ghost" onClick={() => transitionLoanStatus(row, "PENDING_AUTHORIZATION")}>
                          Review
                        </button>
                      )}
                      {row.loan.status === "PENDING_AUTHORIZATION" && CAN_AUTHORIZE_LOAN_ORIGINATION_ROLES.includes(currentUserRole) && (
                        <button className="grims-btn-ghost" onClick={() => transitionLoanStatus(row, "APPROVED")}>
                          Authorize
                        </button>
                      )}
                      {row.loan.status === "APPROVED" && CAN_EDIT_LOANS_ROLES.includes(currentUserRole) && (
                        <button className="grims-btn-ghost" onClick={() => transitionLoanStatus(row, "DISBURSED")}>
                          Disburse
                        </button>
                      )}
                      {row.loan.status === "DISBURSED" && (
                        <button className="grims-btn-ghost" onClick={() => setSelected(row)}>
                          Record payment
                        </button>
                      )}
                    </div>
                    {rowErrors[row.loan.id] && (
                      <span style={{ fontSize: "0.75rem", color: "var(--grims-danger)" }}>{rowErrors[row.loan.id]}</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <PaymentModal
          loan={selected}
          onClose={() => setSelected(null)}
          onSubmit={(form) => recordPayment(selected, form)}
          onMobileMoneyCharge={(form) => chargeMobileMoney(selected, form)}
        />
      )}
    </div>
  );
}

function StatCard({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="grims-card" style={{ padding: "0.9rem 1.2rem", minWidth: 140 }}>
      <div className="grims-label">{label}</div>
      <div className="grims-stat-value" style={{ fontSize: "1.3rem", color: tone || "var(--grims-ink)" }}>
        {value}
      </div>
    </div>
  );
}

function PaymentModal({
  loan,
  onClose,
  onSubmit,
  onMobileMoneyCharge,
}: {
  loan: LoanRow;
  onClose: () => void;
  onSubmit: (form: { amountGhs: number; method: string; momoReference?: string }) => void;
  onMobileMoneyCharge: (form: { amountGhs: number; provider: string; phone: string }) => void;
}) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("CASH");
  const [momoReference, setMomoReference] = useState("");
  const [momoMode, setMomoMode] = useState<"manual" | "realtime">("realtime");
  const [momoProvider, setMomoProvider] = useState("mtn");
  const [momoPhone, setMomoPhone] = useState("");

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(11,15,23,0.4)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 50,
      }}
      onClick={onClose}
    >
      <div
        className="grims-card"
        style={{ padding: "1.5rem", width: 360, display: "flex", flexDirection: "column", gap: "0.8rem" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ fontSize: "1.05rem", fontWeight: 600 }}>Record payment — {loan.loan.loanNumber}</h2>
        <label style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>
          Amount (GH₵)
          <input
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            style={{ display: "block", width: "100%", marginTop: "0.3rem", padding: "0.55rem 0.7rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
          />
        </label>
        <label style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>
          Method
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            style={{ display: "block", width: "100%", marginTop: "0.3rem", padding: "0.55rem 0.7rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
          >
            <option value="CASH">Cash</option>
            <option value="MOMO">Mobile money</option>
            <option value="BANK_DEPOSIT">Bank deposit</option>
            <option value="CHEQUE">Cheque</option>
          </select>
        </label>
        {method === "MOMO" && (
          <>
            <div style={{ display: "flex", gap: "0.5rem", fontSize: "0.8rem" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                <input type="radio" checked={momoMode === "realtime"} onChange={() => setMomoMode("realtime")} />
                Collect via mobile money (customer pays now)
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                <input type="radio" checked={momoMode === "manual"} onChange={() => setMomoMode("manual")} />
                Enter MoMo reference manually
              </label>
            </div>
            {momoMode === "realtime" ? (
              <>
                <label style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>
                  Provider
                  <select
                    value={momoProvider}
                    onChange={(e) => setMomoProvider(e.target.value)}
                    style={{ display: "block", width: "100%", marginTop: "0.3rem", padding: "0.55rem 0.7rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
                  >
                    <option value="mtn">MTN Mobile Money</option>
                    <option value="vod">Telecel Cash</option>
                    <option value="atl">AirtelTigo Money</option>
                  </select>
                </label>
                <label style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>
                  Customer phone number
                  <input
                    value={momoPhone}
                    onChange={(e) => setMomoPhone(e.target.value)}
                    placeholder="0241234567"
                    style={{ display: "block", width: "100%", marginTop: "0.3rem", padding: "0.55rem 0.7rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
                  />
                </label>
              </>
            ) : (
              <label style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>
                MoMo reference
                <input
                  value={momoReference}
                  onChange={(e) => setMomoReference(e.target.value)}
                  style={{ display: "block", width: "100%", marginTop: "0.3rem", padding: "0.55rem 0.7rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
                />
              </label>
            )}
          </>
        )}
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
          <button className="grims-btn-ghost" onClick={onClose} style={{ flex: 1 }}>
            Cancel
          </button>
          <button
            className="grims-btn-primary"
            style={{ flex: 1 }}
            onClick={() =>
              method === "MOMO" && momoMode === "realtime"
                ? onMobileMoneyCharge({ amountGhs: Number(amount), provider: momoProvider, phone: momoPhone })
                : onSubmit({ amountGhs: Number(amount), method, momoReference })
            }
          >
            {method === "MOMO" && momoMode === "realtime" ? "Request mobile money payment" : "Issue receipt"}
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { PRICING_PLANS, DEFAULT_PLAN_CODE } from "@/lib/shared/pricing-plans";

export default function SignupPage() {
  const [orgName, setOrgName] = useState("");
  const [slug, setSlug] = useState("");
  const [email, setEmail] = useState("");
  const [planCode, setPlanCode] = useState(DEFAULT_PLAN_CODE);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("plan");
    if (requested && PRICING_PLANS.some((p) => p.code === requested)) setPlanCode(requested);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgName, slug, email, planCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Something went wrong");
        return;
      }
      window.location.href = `/signup/success?ref=${encodeURIComponent(data.reference)}&plan=${encodeURIComponent(
        planCode
      )}`;
    } catch {
      setError("Could not reach the server — please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "var(--grims-bg)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "7rem 2rem 3rem",
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          background: "var(--grims-surface)",
          borderRadius: "var(--radius-lg)",
          boxShadow: "var(--shadow-lg)",
          padding: "2.5rem",
          width: "100%",
          maxWidth: 480,
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600, color: "var(--grims-ink)" }}>
          Start your BROADVIEW workspace
        </h1>
        <p style={{ color: "var(--grims-ink-secondary)", fontSize: "0.95rem" }}>
          A dedicated, isolated lending workspace for your organisation. Pay by MoMo or bank transfer — no card needed.
        </p>

        <label style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>
          Organisation name
          <input
            required
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            placeholder="Acme Microfinance"
            style={inputStyle}
          />
        </label>

        <label style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>
          Workspace address
          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
            <input
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              placeholder="acme"
              pattern="[a-z0-9-]{3,32}"
              style={{ ...inputStyle, flex: 1 }}
            />
            <span style={{ color: "var(--grims-ink-tertiary)", fontSize: "0.85rem" }}>
              .{process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost"}
            </span>
          </div>
        </label>

        <label style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>
          Your email
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            style={inputStyle}
          />
        </label>

        <div>
          <span style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>Choose a plan</span>
          <div style={{ marginTop: "0.5rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
            {PRICING_PLANS.map((p) => {
              const selected = planCode === p.code;
              return (
                <label
                  key={p.code}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    padding: "0.75rem 0.9rem",
                    borderRadius: "var(--radius-md)",
                    border: `1.5px solid ${selected ? "var(--grims-navy)" : "var(--grims-border)"}`,
                    background: selected ? "rgba(15,42,74,0.05)" : "transparent",
                    cursor: "pointer",
                    transition: "border-color .15s, background .15s",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                    <input
                      type="radio"
                      name="plan"
                      checked={selected}
                      onChange={() => setPlanCode(p.code)}
                      style={{ accentColor: "var(--grims-navy)" }}
                    />
                    <span>
                      <span style={{ display: "block", fontSize: "0.9rem", fontWeight: 700, color: "var(--grims-ink)" }}>
                        {p.name} {p.highlight && <span style={{ color: "var(--grims-gold)" }}>· Popular</span>}
                      </span>
                      <span style={{ display: "block", fontSize: "0.78rem", color: "var(--grims-ink-tertiary)" }}>{p.tagline}</span>
                    </span>
                  </span>
                  <span style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--grims-ink)", whiteSpace: "nowrap" }}>
                    GH₵{p.priceGhs}<span style={{ fontSize: "0.72rem", fontWeight: 500, color: "var(--grims-ink-tertiary)" }}>/mo</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        {error && <p style={{ color: "var(--grims-danger)", fontSize: "0.85rem" }}>{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          style={{
            background: "var(--grims-navy)",
            color: "white",
            border: "none",
            borderRadius: "var(--radius-md)",
            padding: "0.75rem 1rem",
            fontWeight: 600,
            cursor: submitting ? "default" : "pointer",
            opacity: submitting ? 0.7 : 1,
          }}
        >
          {submitting ? "Submitting…" : "Get payment details"}
        </button>
      </form>
    </main>
  );
}

const inputStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  marginTop: "0.35rem",
  padding: "0.6rem 0.75rem",
  borderRadius: "var(--radius-sm)",
  border: "1px solid var(--grims-border)",
  fontSize: "0.95rem",
};

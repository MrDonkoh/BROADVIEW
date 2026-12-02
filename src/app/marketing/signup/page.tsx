"use client";

import { useState } from "react";

export default function SignupPage() {
  const [orgName, setOrgName] = useState("");
  const [slug, setSlug] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgName, slug, email, planCode: "starter" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Something went wrong");
        return;
      }
      window.location.href = data.authorizationUrl;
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
        padding: "2rem",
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
          maxWidth: 420,
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600, color: "var(--grims-ink)" }}>
          Start your BROADVIEW workspace
        </h1>
        <p style={{ color: "var(--grims-ink-secondary)", fontSize: "0.95rem" }}>
          A dedicated, isolated lending workspace for your organisation. Test-mode checkout — no real charge yet.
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
          {submitting ? "Starting checkout…" : "Continue to payment"}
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

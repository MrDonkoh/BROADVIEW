"use client";

import { useEffect, useState } from "react";
import { PRICING_PLANS } from "@/lib/shared/pricing-plans";
import { MANUAL_PAYMENT_METHODS } from "@/lib/shared/payment-instructions";

export default function SignupSuccessPage() {
  const [reference, setReference] = useState("");
  const [planCode, setPlanCode] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setReference(params.get("ref") ?? "");
    setPlanCode(params.get("plan") ?? "");
  }, []);

  const plan = PRICING_PLANS.find((p) => p.code === planCode);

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
      <div
        style={{
          background: "var(--grims-surface)",
          borderRadius: "var(--radius-lg)",
          boxShadow: "var(--shadow-lg)",
          padding: "2.5rem",
          width: "100%",
          maxWidth: 560,
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600, color: "var(--grims-ink)" }}>
          One step left — pay to activate your workspace
        </h1>
        <p style={{ color: "var(--grims-ink-secondary)", marginTop: "0.6rem", fontSize: "0.95rem" }}>
          {plan ? (
            <>
              Pay <strong>GH₵{plan.priceGhs}</strong> for the <strong>{plan.name}</strong> plan using any of the
              methods below. Include your reference so we can match your payment.
            </>
          ) : (
            "Pay using any of the methods below, and include your reference so we can match your payment."
          )}
        </p>

        <div
          style={{
            marginTop: "1.25rem",
            padding: "0.9rem 1rem",
            borderRadius: "var(--radius-md)",
            border: "1.5px dashed var(--grims-border-strong)",
            background: "rgba(15,42,74,0.04)",
          }}
        >
          <span style={{ fontSize: "0.78rem", color: "var(--grims-ink-tertiary)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Your reference
          </span>
          <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--grims-ink)", fontFamily: "monospace", marginTop: "0.2rem" }}>
            {reference || "—"}
          </div>
        </div>

        <div style={{ marginTop: "1.5rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {MANUAL_PAYMENT_METHODS.map((m) => (
            <div
              key={m.label}
              style={{
                padding: "0.9rem 1rem",
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--grims-border)",
              }}
            >
              <div style={{ fontWeight: 700, fontSize: "0.92rem", color: "var(--grims-ink)" }}>{m.label}</div>
              <div style={{ fontSize: "0.88rem", color: "var(--grims-ink-secondary)", marginTop: "0.25rem" }}>
                {m.accountName} &middot; {m.accountNumber}
                {m.branch ? ` · ${m.branch}` : ""}
              </div>
            </div>
          ))}
        </div>

        <p style={{ color: "var(--grims-ink-tertiary)", fontSize: "0.85rem", marginTop: "1.5rem" }}>
          Once we confirm your payment, you&rsquo;ll get an email at the address you signed up with, with your
          workspace address and login details. This usually takes a few hours during business hours.
        </p>
      </div>
    </main>
  );
}

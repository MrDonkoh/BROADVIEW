"use client";

import { useState } from "react";

interface Branding {
  companyDisplayName: string;
  logoUrl: string | null;
  primaryColor: string;
  currencyCode: string;
  receiptNumberPrefix: string;
}

export function BrandingForm({ initial }: { initial: Branding | undefined }) {
  const [form, setForm] = useState<Branding>(
    initial ?? {
      companyDisplayName: "",
      logoUrl: "",
      primaryColor: "#1f4e3d",
      currencyCode: "GHS",
      receiptNumberPrefix: "TXN",
    }
  );
  const [saved, setSaved] = useState(false);

  async function save() {
    await fetch("/api/settings/branding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div
      style={{
        background: "var(--grims-surface)",
        borderRadius: "var(--radius-md)",
        padding: "1.5rem",
        maxWidth: 480,
        display: "flex",
        flexDirection: "column",
        gap: "0.9rem",
      }}
    >
      <Field label="Company display name" value={form.companyDisplayName} onChange={(v) => setForm({ ...form, companyDisplayName: v })} />
      <Field label="Logo URL" value={form.logoUrl ?? ""} onChange={(v) => setForm({ ...form, logoUrl: v })} />
      <Field label="Primary color" value={form.primaryColor} onChange={(v) => setForm({ ...form, primaryColor: v })} type="color" />
      <Field label="Currency code" value={form.currencyCode} onChange={(v) => setForm({ ...form, currencyCode: v })} />
      <Field label="Receipt number prefix" value={form.receiptNumberPrefix} onChange={(v) => setForm({ ...form, receiptNumberPrefix: v })} />
      <button
        onClick={save}
        style={{
          background: "var(--grims-navy)",
          color: "white",
          border: "none",
          borderRadius: "var(--radius-sm)",
          padding: "0.6rem",
          fontWeight: 600,
        }}
      >
        {saved ? "Saved" : "Save changes"}
      </button>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <label style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)" }}>
      {label}
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          display: "block",
          width: "100%",
          marginTop: "0.3rem",
          padding: "0.55rem 0.7rem",
          borderRadius: "var(--radius-sm)",
          border: "1px solid var(--grims-border)",
        }}
      />
    </label>
  );
}

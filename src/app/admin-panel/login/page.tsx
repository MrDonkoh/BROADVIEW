"use client";

import { useState } from "react";

export default function AdminLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Login failed");
      return;
    }
    window.location.href = "/tenants";
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "var(--grims-navy)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          background: "var(--grims-surface)",
          borderRadius: "var(--radius-lg)",
          boxShadow: "var(--shadow-lg)",
          padding: "2.5rem",
          width: 360,
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
        }}
      >
        <h1 style={{ fontSize: "1.25rem", fontWeight: 600 }}>BROADVIEW — Super Admin</h1>
        <input
          required
          type="email"
          placeholder="Admin email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={{ padding: "0.6rem", borderRadius: 8, border: "1px solid var(--grims-border)" }}
        />
        <input
          required
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={{ padding: "0.6rem", borderRadius: 8, border: "1px solid var(--grims-border)" }}
        />
        {error && <p style={{ color: "var(--grims-danger)", fontSize: "0.85rem" }}>{error}</p>}
        <button
          type="submit"
          style={{
            background: "var(--grims-navy)",
            color: "white",
            border: "none",
            borderRadius: 8,
            padding: "0.6rem",
            fontWeight: 600,
          }}
        >
          Sign in
        </button>
      </form>
    </main>
  );
}

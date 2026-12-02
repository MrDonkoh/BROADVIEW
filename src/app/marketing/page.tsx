import Link from "next/link";

export default function MarketingHomePage() {
  return (
    <main style={{ minHeight: "100vh", background: "var(--grims-bg)" }}>
      <section
        style={{
          maxWidth: 880,
          margin: "0 auto",
          padding: "5rem 1.5rem 3rem",
          textAlign: "center",
        }}
      >
        <h1 style={{ fontSize: "2.5rem", fontWeight: 700, color: "var(--grims-ink)" }}>
          Lending management, built for Ghana
        </h1>
        <p style={{ marginTop: "1rem", fontSize: "1.1rem", color: "var(--grims-ink-secondary)" }}>
          BROADVIEW gives your microfinance or lending organisation its own private, isolated
          workspace — client and loan management, collections, receipts, and reporting — set up
          automatically as soon as you subscribe.
        </p>
        <Link
          href="/signup"
          style={{
            display: "inline-block",
            marginTop: "2rem",
            background: "var(--grims-navy)",
            color: "white",
            padding: "0.8rem 1.6rem",
            borderRadius: "var(--radius-md)",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          Start your workspace
        </Link>
      </section>

      <section
        style={{
          maxWidth: 880,
          margin: "0 auto",
          padding: "0 1.5rem 4rem",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "1.5rem",
        }}
      >
        {[
          { title: "Your own database", body: "Every organisation gets a fully isolated workspace — your data never shares a database with anyone else's." },
          { title: "Branded to you", body: "Set your own company name, logo and colors. Your workspace, your brand." },
          { title: "Built for lenders", body: "Clients, loan products, repayment schedules, collections and receipts — out of the box." },
        ].map((card) => (
          <div
            key={card.title}
            style={{
              background: "var(--grims-surface)",
              borderRadius: "var(--radius-md)",
              boxShadow: "var(--shadow-sm)",
              padding: "1.5rem",
            }}
          >
            <h3 style={{ fontWeight: 600, marginBottom: "0.5rem" }}>{card.title}</h3>
            <p style={{ color: "var(--grims-ink-secondary)", fontSize: "0.95rem" }}>{card.body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}

export default function SignupSuccessPage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        background: "var(--grims-bg)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "2rem",
        textAlign: "center",
      }}
    >
      <div style={{ maxWidth: 480 }}>
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600, color: "var(--grims-ink)" }}>
          Payment received — setting up your workspace
        </h1>
        <p style={{ color: "var(--grims-ink-secondary)", marginTop: "0.75rem" }}>
          Your Paystack payment has gone through. We&rsquo;re provisioning your isolated
          workspace now (this usually takes under a minute). You&rsquo;ll receive your
          login details by email shortly.
        </p>
      </div>
    </main>
  );
}

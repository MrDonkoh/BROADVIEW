import { desc } from "drizzle-orm";
import { getControlDb, controlSchema } from "../../../lib/control/db";
import { SignupActionButtons } from "./SignupActionButtons";
import { AdminNav } from "../AdminNav";

export const dynamic = "force-dynamic";

export default async function SignupsPage() {
  const db = getControlDb();
  const signups = await db
    .select()
    .from(controlSchema.pendingSignups)
    .orderBy(desc(controlSchema.pendingSignups.createdAt));

  return (
    <main style={{ padding: "2rem", background: "var(--grims-bg)", minHeight: "100vh" }}>
      <h1 style={{ fontSize: "1.5rem", fontWeight: 600, marginBottom: "1rem" }}>Signups awaiting payment</h1>
      <AdminNav active="signups" />
      <table style={{ width: "100%", background: "var(--grims-surface)", borderRadius: "var(--radius-md)" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "1px solid var(--grims-border)" }}>
            <th style={cellStyle}>Organisation</th>
            <th style={cellStyle}>Slug</th>
            <th style={cellStyle}>Owner email</th>
            <th style={cellStyle}>Plan</th>
            <th style={cellStyle}>Reference</th>
            <th style={cellStyle}>Status</th>
            <th style={cellStyle}>Requested</th>
            <th style={cellStyle}></th>
          </tr>
        </thead>
        <tbody>
          {signups.map((s) => (
            <tr key={s.id} style={{ borderBottom: "1px solid var(--grims-border-subtle)" }}>
              <td style={cellStyle}>{s.orgName}</td>
              <td style={cellStyle}>{s.slug}</td>
              <td style={cellStyle}>{s.ownerEmail}</td>
              <td style={cellStyle}>{s.planCode}</td>
              <td style={{ ...cellStyle, fontFamily: "monospace", fontSize: "0.8rem" }}>{s.reference}</td>
              <td style={cellStyle}>{s.status}</td>
              <td style={cellStyle}>{new Date(s.createdAt).toLocaleString()}</td>
              <td style={cellStyle}>{s.status === "awaiting_payment" && <SignupActionButtons signupId={s.id} />}</td>
            </tr>
          ))}
          {signups.length === 0 && (
            <tr>
              <td style={cellStyle} colSpan={8}>
                No signup requests yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </main>
  );
}

const cellStyle: React.CSSProperties = { padding: "0.75rem 1rem", fontSize: "0.9rem" };

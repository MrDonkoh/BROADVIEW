import { headers } from "next/headers";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { resolveTenantFromHeaders } from "@/lib/tenant/resolve";
import { getTenantDbByConnection } from "@/lib/tenant/db";
import { users } from "../../../../../db/tenant-schema/schema";
import { eq } from "drizzle-orm";
import { verifySignedSessionToken, SESSION_COOKIE_NAME } from "@/lib/server/crypto-auth";
import { canViewAccountingReports } from "@/lib/tenant/accounting";
import type { SessionUser } from "@/types/database";
import { GeneralLedgerWorkspace } from "./GeneralLedgerWorkspace";

export const dynamic = "force-dynamic";

export default async function GeneralLedgerPage() {
  const h = await headers();
  const tenant = await resolveTenantFromHeaders(h);
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? verifySignedSessionToken(token) : null;
  if (!payload) redirect("/login");

  const db = getTenantDbByConnection(tenant);
  const [user] = await db.select().from(users).where(eq(users.id, payload.uid)).limit(1);
  if (!user || user.status !== "ACTIVE") redirect("/login");

  const allowed = canViewAccountingReports(user as unknown as SessionUser);

  return (
    <main style={{ padding: "2rem", background: "var(--grims-bg)", minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: "0.25rem" }}>
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600 }}>General ledger</h1>
        <a href="/ledger" className="grims-btn-ghost">
          Back to ledger
        </a>
      </div>
      <p style={{ color: "var(--grims-ink-secondary)", marginBottom: "1.5rem", fontSize: "0.9rem" }}>
        Computed-on-read journal entries, trial balance and income statement for {user.officeName || "your office"}.
      </p>
      {allowed ? (
        <GeneralLedgerWorkspace />
      ) : (
        <div className="grims-card" style={{ padding: "1.25rem" }}>
          Your role does not permit viewing accounting reports.
        </div>
      )}
    </main>
  );
}

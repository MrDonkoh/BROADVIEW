export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { notesForMonth, addNote, markReviewed, reopenReview } from "@/lib/server/kpi-notes";
import { freezeKpiMonth } from "@/lib/server/ledger-analytics";
import { removeFrozenMonth } from "@/lib/server/kpi-snapshots";
import { appendAuditLog } from "@/lib/server/db";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/kpi-notes?month=YYYY-MM — monitoring notes and review status for a month. */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const month = req.nextUrl.searchParams.get("month") || "";
  const r = notesForMonth(user, month);
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, notes: r.notes, review: r.review, canComment: r.canComment, canReopen: r.canReopen });
}

/** POST — add a note ({ month, officerName?, body }) or mark reviewed ({ month, action: "review" }). */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = (await req.json().catch(() => ({}))) as { month?: string; officerName?: string | null; body?: string; action?: string };
  const month = String(b.month || "");
  if (b.action === "unfreeze") {
    if (user.role !== "SYSTEM_ADMIN" || user.status !== "ACTIVE") return NextResponse.json({ ok: false, message: "Only a System Administrator can reopen a reviewed month." }, { status: 403 });
    if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ ok: false, message: "Bad month." }, { status: 400 });
    removeFrozenMonth(month);
    await reopenReview(month);
    await appendAuditLog({ userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role, officeId: user.officeId, officeName: user.officeName, action: "STAFF_KPI_SNAPSHOT", recordReference: `kpi-snapshot/${month}`, summary: `${user.fullName} reopened the frozen ${month} staff scorecard.` });
    return NextResponse.json({ ok: true });
  }
  const r = b.action === "review" ? await markReviewed(user, month) : await addNote(user, { month, officerName: b.officerName, body: String(b.body || "") });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  if (b.action === "review") {
    // Reviewing a month freezes its figures, so later ledger edits can't change what was reviewed.
    const f = freezeKpiMonth(user, month);
    if (!f.ok) return NextResponse.json({ ok: false, message: f.message }, { status: 400 });
    await appendAuditLog({ userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role, officeId: user.officeId, officeName: user.officeName, action: "STAFF_KPI_SNAPSHOT", recordReference: `kpi-snapshot/${month}`, summary: `${user.fullName} reviewed and froze the ${month} staff scorecard.` });
  }
  return NextResponse.json({ ok: true });
}

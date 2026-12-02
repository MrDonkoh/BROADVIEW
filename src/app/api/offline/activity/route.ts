export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { requireUser } from "../../ledger/_shared";
import { auditLogs, clients, collections, loans, receipts } from "../../../../../db/tenant-schema/schema";

// Matches GRIMS's isOfflineReviewer(): offline oversight is a System
// Administrator-only view, not gated by the broader canViewAuditLogs flag.
const isOfflineReviewer = (role: string) => role === "SYSTEM_ADMIN";

/**
 * GET /api/offline/activity[?summary=1] — offline receipts awaiting
 * review and recently checked-in devices (System Administrators only).
 * Device state has no dedicated table (see checkin/route.ts) — it's
 * derived here from the latest OFFICER_CHECKIN audit-log row per device.
 */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  if (!isOfflineReviewer(user.role)) {
    return NextResponse.json({ ok: false, message: "Only System Administrators can view offline activity." }, { status: 403 });
  }
  const db = getTenantDb();

  const pending = await db
    .select({ collection: collections, receipt: receipts, loan: loans, client: clients })
    .from(collections)
    .innerJoin(receipts, eq(receipts.collectionId, collections.id))
    .innerJoin(loans, eq(loans.id, collections.loanId))
    .innerJoin(clients, eq(clients.id, collections.clientId))
    .where(and(isNotNull(collections.offlineId), eq(collections.reviewStatus, "PENDING_REVIEW")))
    .orderBy(desc(collections.collectedAt));

  const checkins = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.actionType, "OFFICER_CHECKIN"))
    .orderBy(desc(auditLogs.createdAt))
    .limit(500);
  const latestByDevice = new Map<string, (typeof checkins)[number]>();
  for (const c of checkins) {
    if (c.targetId && !latestByDevice.has(c.targetId)) latestByDevice.set(c.targetId, c);
  }
  const devices = [...latestByDevice.entries()].map(([deviceId, c]) => ({ deviceId, lastSeenAt: c.createdAt, ...((c.detail as object) || {}) }));

  if (new URL(req.url).searchParams.get("summary")) {
    return NextResponse.json({ ok: true, allowed: true, receiptsToReview: pending.length, devices: devices.length });
  }

  return NextResponse.json({
    ok: true,
    payments: pending.map((p) => ({
      offlineId: p.collection.offlineId,
      receiptNumber: p.receipt.receiptNumber,
      loanNumber: p.loan.loanNumber,
      clientName: p.client.fullName,
      amountGhs: p.collection.amountGhs,
      method: p.collection.method,
      collectedAt: p.collection.collectedAt,
    })),
    devices,
  });
});

/** POST /api/offline/activity { offlineId, action: "VERIFY" | "REJECT", note } */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  if (!isOfflineReviewer(user.role)) {
    return NextResponse.json({ ok: false, message: "Only System Administrators can review offline receipts." }, { status: 403 });
  }
  const db = getTenantDb();
  const body = await req.json().catch(() => ({}));
  const offlineId = String(body.offlineId || "");
  const action = body.action === "REJECT" ? "REJECT" : "VERIFY";
  const note = String(body.note || "").trim();
  if (action === "REJECT" && note.length < 3) {
    return NextResponse.json({ ok: false, message: "Give a reason for rejecting this receipt." }, { status: 400 });
  }

  const [existing] = await db.select().from(collections).where(eq(collections.offlineId, offlineId)).limit(1);
  if (!existing) return NextResponse.json({ ok: false, message: "Offline receipt not found." }, { status: 404 });

  const newStatus = action === "VERIFY" ? "VERIFIED" : "REJECTED";
  await db.update(collections).set({ reviewStatus: newStatus }).where(eq(collections.id, existing.id));

  await db.insert(auditLogs).values({
    id: `audit-${Date.now().toString(36)}`,
    actorId: user.uid,
    actionType: action === "VERIFY" ? "OFFLINE_RECEIPT_VERIFIED" : "OFFLINE_RECEIPT_REJECTED",
    targetType: "collection",
    targetId: existing.id,
    detail: { offlineId, note: note || null },
    createdAt: new Date(),
  });

  return NextResponse.json({ ok: true, message: action === "VERIFY" ? "Receipt verified." : "Receipt rejected." });
});

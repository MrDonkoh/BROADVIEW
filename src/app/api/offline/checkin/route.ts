export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { requireUser } from "../../ledger/_shared";
import { auditLogs } from "../../../../../db/tenant-schema/schema";

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

/**
 * POST /api/offline/checkin — a device reports what it is still holding,
 * sent whenever it comes back online. No dedicated devices table exists
 * (or is needed) for this — each check-in is simply an audit-log entry;
 * src/app/api/offline/activity/route.ts derives the latest-per-device
 * view by reading these back.
 *
 * NOTE: this route previously had no legacy-store-guard at all and called
 * straight into the single shared JSON ledger (src/lib/server/offline-activity.ts),
 * meaning every tenant's device check-ins silently wrote into ONE shared file
 * — a real cross-tenant leak, not just a disabled stub like the other
 * offline routes. This rewrite onto tenant-scoped Postgres closes that.
 */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const db = getTenantDb();
  const body = await req.json().catch(() => ({}));

  const deviceId = String(body.deviceId || "").toUpperCase();
  if (!/^[A-Z0-9]{3,8}$/.test(deviceId)) {
    return NextResponse.json({ ok: false, message: "Invalid device id." }, { status: 400 });
  }
  const n = (v: unknown) => Math.max(0, Math.min(100000, Number(v) || 0));

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "OFFICER_CHECKIN",
    targetType: "device",
    targetId: deviceId,
    detail: {
      userName: user.fullName,
      officeId: user.officeId,
      officeName: user.officeName,
      lastSyncAt: typeof body.lastSyncAt === "string" ? body.lastSyncAt : null,
      bundleAt: typeof body.bundleAt === "string" ? body.bundleAt : null,
      pendingPayments: n(body.pendingPayments),
      pendingDocs: n(body.pendingDocs),
      failed: n(body.failed),
      userAgent: (req as NextRequest).headers.get("user-agent")?.slice(0, 160) || "",
    },
    createdAt: new Date(),
  });

  return NextResponse.json({ ok: true });
});

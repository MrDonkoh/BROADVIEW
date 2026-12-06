import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getControlDb, controlSchema } from "../../../../../../lib/control/db";
import { verifyAdminSessionToken, ADMIN_SESSION_COOKIE_NAME } from "../../../../../../lib/admin/auth";
import { provisionTenant } from "../../../../../../lib/provisioning/create-tenant";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = verifyAdminSessionToken(req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const controlDb = getControlDb();
  const [pending] = await controlDb
    .select()
    .from(controlSchema.pendingSignups)
    .where(eq(controlSchema.pendingSignups.id, id))
    .limit(1);
  if (!pending) {
    return NextResponse.json({ error: "signup request not found" }, { status: 404 });
  }
  if (pending.status !== "awaiting_payment") {
    return NextResponse.json({ error: `signup is already "${pending.status}"` }, { status: 409 });
  }

  const { tenantId } = await provisionTenant({
    slug: pending.slug,
    name: pending.orgName,
    ownerEmail: pending.ownerEmail,
    ownerUsername: pending.ownerUsername,
    ownerTemporaryPassword: pending.ownerTemporaryPassword,
  });

  await controlDb
    .update(controlSchema.pendingSignups)
    .set({ status: "confirmed", confirmedAt: new Date() })
    .where(eq(controlSchema.pendingSignups.id, id));

  return NextResponse.json({ status: "ok", tenantId });
}

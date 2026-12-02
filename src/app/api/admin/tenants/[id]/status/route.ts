import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getControlDb, controlSchema } from "../../../../../../lib/control/db";
import { verifyAdminSessionToken, ADMIN_SESSION_COOKIE_NAME } from "../../../../../../lib/admin/auth";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = verifyAdminSessionToken(req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const { status } = (await req.json()) as { status?: string };
  if (status !== "active" && status !== "suspended") {
    return NextResponse.json({ error: "status must be 'active' or 'suspended'" }, { status: 400 });
  }

  const db = getControlDb();
  await db.update(controlSchema.tenants).set({ status }).where(eq(controlSchema.tenants.id, id));

  return NextResponse.json({ status: "ok" });
}

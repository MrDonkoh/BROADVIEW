import { NextRequest, NextResponse } from "next/server";
import { eq, asc } from "drizzle-orm";
import { getControlDb, controlSchema } from "../../../../../../lib/control/db";
import { verifyAdminSessionToken, ADMIN_SESSION_COOKIE_NAME, createImpersonationTicket } from "../../../../../../lib/admin/auth";
import { getTenantDbByConnection } from "../../../../../../lib/tenant/db";
import { users } from "../../../../../../../db/tenant-schema/schema";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = verifyAdminSessionToken(req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const controlDb = getControlDb();
  const [tenant] = await controlDb.select().from(controlSchema.tenants).where(eq(controlSchema.tenants.id, id)).limit(1);
  if (!tenant) {
    return NextResponse.json({ error: "tenant not found" }, { status: 404 });
  }
  if (tenant.status !== "active") {
    return NextResponse.json({ error: `tenant is "${tenant.status}", not active` }, { status: 409 });
  }

  const tenantDb = getTenantDbByConnection({ dbName: tenant.dbName, dbHost: tenant.dbHost, dbPort: tenant.dbPort });
  const [owner] = await tenantDb
    .select()
    .from(users)
    .where(eq(users.role, "SYSTEM_ADMIN"))
    .orderBy(asc(users.createdAt))
    .limit(1);
  if (!owner) {
    return NextResponse.json({ error: "no admin user found in this tenant's workspace" }, { status: 500 });
  }

  const ticket = createImpersonationTicket(tenant.slug, owner.id);
  const rootDomain = process.env.ROOT_DOMAIN ?? "localhost";
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  const port = req.nextUrl.port ? `:${req.nextUrl.port}` : "";
  const url = `${proto}://${tenant.slug}.${rootDomain}${port}/api/tenant-impersonate?ticket=${encodeURIComponent(ticket)}`;

  return NextResponse.json({ url });
}

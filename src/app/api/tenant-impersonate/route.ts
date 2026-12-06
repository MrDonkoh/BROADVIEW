import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { withTenantContext } from "../../../lib/tenant/resolve";
import { getCurrentTenant } from "../../../lib/tenant/context";
import { getTenantDb } from "../../../lib/tenant/db";
import { users } from "../../../../db/tenant-schema/schema";
import { verifyImpersonationTicket } from "../../../lib/admin/auth";
import { createSignedSessionToken, SESSION_COOKIE_NAME } from "../../../lib/server/crypto-auth";
import type { SessionUser } from "../../../types/database";

export const GET = withTenantContext(async (req: Request) => {
  const incoming = new URL(req.url);
  const ticket = incoming.searchParams.get("ticket");

  // req.url's own origin isn't reliable for a subdomain request in this
  // setup (the dev server normalizes it to the bind address) — rebuild the
  // real browser-facing origin from the Host header instead, same as
  // middleware.ts's publicUrl() does.
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? incoming.host;
  const proto = req.headers.get("x-forwarded-proto") ?? incoming.protocol.replace(":", "");
  const destination = (path: string) => new URL(path, `${proto}://${host}`);

  const payload = verifyImpersonationTicket(ticket);
  if (!payload) {
    return NextResponse.redirect(destination("/login?error=impersonation_expired"));
  }

  const tenant = getCurrentTenant();
  if (payload.slug !== tenant.slug) {
    return NextResponse.redirect(destination("/login?error=impersonation_mismatch"));
  }

  const db = getTenantDb();
  const [u] = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
  if (!u || u.status !== "ACTIVE") {
    return NextResponse.redirect(destination("/login?error=impersonation_invalid_user"));
  }

  const sessionUser: SessionUser = {
    uid: u.id,
    username: u.username,
    fullName: u.fullName,
    employeeId: u.employeeId,
    officeId: u.officeId ?? "",
    officeName: u.officeName ?? "",
    position: u.position ?? "",
    role: u.role as SessionUser["role"],
    status: u.status as SessionUser["status"],
    isRegionalAuthorizer: u.isRegionalAuthorizer,
    authorizerSlot: u.authorizerSlot as SessionUser["authorizerSlot"],
    authorizerTitle: u.authorizerTitle,
    mustChangePassword: u.mustChangePassword,
    customRoleId: u.customRoleId ?? null,
  };

  const token = createSignedSessionToken(sessionUser, false, { impersonation: true });
  const response = NextResponse.redirect(destination("/dashboard"));
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return response;
});

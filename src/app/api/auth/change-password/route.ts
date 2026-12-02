export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { changeOwnPassword } from "@/lib/tenant/staff";
import { createSignedSessionToken, SESSION_COOKIE_NAME } from "@/lib/server/crypto-auth";
import type { SessionUser } from "@/types/database";

/**
 * Postgres-backed self-service password change. Deliberately does NOT use
 * ../../ledger/_shared.ts's requireUser() — that helper 403s whenever
 * mustChangePassword is true, which is exactly the state a user hits this
 * route to clear. getServerSessionUser() has no such gate.
 */
export const POST = withTenantContext(async (req: Request) => {
  const sessionUser = await getServerSessionUser(req as NextRequest);
  if (!sessionUser) {
    return NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as { currentPassword?: string; newPassword?: string };
  if (!body.currentPassword || !body.newPassword) {
    return NextResponse.json({ ok: false, message: "Both your current password and new password are required." }, { status: 400 });
  }

  const db = getTenantDb();
  const result = await changeOwnPassword(db, sessionUser.uid, body.currentPassword, body.newPassword);
  if (!result.ok) {
    return NextResponse.json({ ok: false, message: result.message }, { status: result.status });
  }

  const refreshedUser: SessionUser = {
    uid: result.staff.id,
    username: result.staff.username,
    fullName: result.staff.fullName,
    employeeId: result.staff.employeeId,
    officeId: result.staff.officeId ?? "",
    officeName: result.staff.officeName ?? "",
    position: result.staff.position ?? "",
    role: result.staff.role as SessionUser["role"],
    status: result.staff.status as SessionUser["status"],
    isRegionalAuthorizer: result.staff.isRegionalAuthorizer,
    authorizerSlot: (result.staff.authorizerSlot as SessionUser["authorizerSlot"]) ?? null,
    authorizerTitle: result.staff.authorizerTitle ?? null,
    mustChangePassword: result.staff.mustChangePassword,
    customRoleId: result.staff.customRoleId ?? null,
  };

  const token = createSignedSessionToken(refreshedUser, false);
  const response = NextResponse.json({ ok: true, user: refreshedUser });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  });

  return response;
});

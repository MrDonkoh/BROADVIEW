import { cookies, headers } from "next/headers";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { SessionUser } from "@/types/database";
import { SESSION_COOKIE_NAME, verifySignedSessionToken } from "./crypto-auth";
import { resolveTenantFromHeaders } from "../tenant/resolve";
import { getTenantDbByConnection } from "../tenant/db";
import { users } from "../../../db/tenant-schema/schema";

/**
 * Resolves and validates the current authenticated BROADVIEW user on the
 * server, re-checking live account status against the tenant's own
 * Postgres database (not a cached/signed claim) so a suspended user is
 * blocked immediately even with a still-valid session token.
 */
export async function getServerSessionUser(req?: NextRequest): Promise<SessionUser | null> {
  let token: string | undefined;
  let requestHeaders: Headers;

  if (req) {
    requestHeaders = req.headers;
    token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!token) {
      const authHeader = req.headers.get("authorization");
      if (authHeader?.startsWith("Bearer ")) {
        token = authHeader.slice(7).trim();
      }
    }
  } else {
    requestHeaders = await headers();
    const cookieStore = await cookies();
    token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  }

  if (!token) return null;

  const signedPayload = verifySignedSessionToken(token);
  if (!signedPayload) return null;

  const tenant = await resolveTenantFromHeaders(requestHeaders).catch(() => null);
  if (!tenant) return null;

  const db = getTenantDbByConnection(tenant);
  const [liveUser] = await db.select().from(users).where(eq(users.id, signedPayload.uid)).limit(1);
  if (!liveUser || liveUser.status !== "ACTIVE") return null;

  return {
    uid: liveUser.id,
    username: liveUser.username,
    fullName: liveUser.fullName,
    employeeId: liveUser.employeeId,
    officeId: liveUser.officeId ?? "",
    officeName: liveUser.officeName ?? "",
    position: liveUser.position ?? "",
    role: liveUser.role as SessionUser["role"],
    status: liveUser.status as SessionUser["status"],
    isRegionalAuthorizer: liveUser.isRegionalAuthorizer,
    authorizerSlot: (liveUser.authorizerSlot as SessionUser["authorizerSlot"]) ?? null,
    authorizerTitle: liveUser.authorizerTitle ?? null,
    mustChangePassword: liveUser.mustChangePassword,
    isImpersonating: signedPayload.imp === true,
    customRoleId: liveUser.customRoleId ?? null,
  };
}

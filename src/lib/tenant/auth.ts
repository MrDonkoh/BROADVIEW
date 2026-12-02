import { eq } from "drizzle-orm";
import { verifyPasswordScrypt, createSignedSessionToken, SESSION_COOKIE_NAME } from "../server/crypto-auth";
import { getTenantDb } from "./db";
import { users } from "../../../db/tenant-schema/schema";
import type { SessionUser } from "../../types/database";

export { SESSION_COOKIE_NAME };

export interface TenantLoginResult {
  ok: true;
  user: SessionUser;
  token: string;
}

export interface TenantLoginFailure {
  ok: false;
  code: "INVALID_CREDENTIALS" | "ACCOUNT_SUSPENDED";
  message: string;
}

/**
 * Postgres-backed login for a tenant workspace — must run inside
 * runWithTenant()/withTenantContext() so getTenantDb() resolves to the
 * right tenant's database. This is the Phase 1 proof that auth works
 * against Postgres instead of GRIMS's original JSON auth vault.
 */
export async function authenticateTenantUser(
  username: string,
  password: string,
  rememberSession = false
): Promise<TenantLoginResult | TenantLoginFailure> {
  const db = getTenantDb();
  const [user] = await db.select().from(users).where(eq(users.username, username.trim())).limit(1);

  if (!user || !verifyPasswordScrypt(password, user.passwordHash)) {
    return { ok: false, code: "INVALID_CREDENTIALS", message: "Incorrect username or password." };
  }
  if (user.status !== "ACTIVE") {
    return { ok: false, code: "ACCOUNT_SUSPENDED", message: "This account is not active." };
  }

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));

  const sessionUser: SessionUser = {
    uid: user.id,
    username: user.username,
    fullName: user.fullName,
    employeeId: user.employeeId,
    officeId: user.officeId ?? "",
    officeName: user.officeName ?? "",
    position: user.position ?? "",
    role: user.role as SessionUser["role"],
    status: user.status as SessionUser["status"],
    isRegionalAuthorizer: user.isRegionalAuthorizer,
    authorizerSlot: (user.authorizerSlot as SessionUser["authorizerSlot"]) ?? null,
    authorizerTitle: user.authorizerTitle ?? null,
    mustChangePassword: user.mustChangePassword,
    customRoleId: user.customRoleId ?? null,
  };
  const token = createSignedSessionToken(sessionUser, rememberSession);

  return { ok: true, token, user: sessionUser };
}

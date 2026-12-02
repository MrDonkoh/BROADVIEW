import crypto from "crypto";
import { hashPasswordScrypt, verifyPasswordScrypt } from "../server/crypto-auth";

const ADMIN_SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET ||
  "broadview-dev-only-insecure-admin-hmac-secret-change-in-production";

export const ADMIN_SESSION_COOKIE_NAME = "broadview_admin_session_token";

interface AdminSessionPayload {
  adminId: string;
  email: string;
  iat: number;
  exp: number;
}

export function createAdminSessionToken(admin: { id: string; email: string }): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: AdminSessionPayload = {
    adminId: admin.id,
    email: admin.email,
    iat: nowSec,
    exp: nowSec + 60 * 60 * 8,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", ADMIN_SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifyAdminSessionToken(token: string | undefined | null): AdminSessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac("sha256", ADMIN_SESSION_SECRET).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as AdminSessionPayload;
    if (!parsed.adminId || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export { hashPasswordScrypt as hashAdminPassword, verifyPasswordScrypt as verifyAdminPassword };

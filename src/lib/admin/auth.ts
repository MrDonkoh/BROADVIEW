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

interface ImpersonationTicketPayload {
  slug: string;
  userId: string;
  iat: number;
  exp: number;
}

// A short-lived, single-purpose ticket that hands an admin session off to a
// real tenant session cookie across subdomains (admin.<domain> -> <slug>.
// <domain>), since a Set-Cookie on one host can't be read on the other — the
// admin side mints this ticket and the tenant side's /api/tenant-impersonate
// redeems it for a real, ordinary tenant session cookie.
export function createImpersonationTicket(slug: string, userId: string): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: ImpersonationTicketPayload = { slug, userId, iat: nowSec, exp: nowSec + 120 };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", ADMIN_SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifyImpersonationTicket(ticket: string | undefined | null): ImpersonationTicketPayload | null {
  if (!ticket || !ticket.includes(".")) return null;
  const [encoded, sig] = ticket.split(".");
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac("sha256", ADMIN_SESSION_SECRET).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as ImpersonationTicketPayload;
    if (!parsed.slug || !parsed.userId || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

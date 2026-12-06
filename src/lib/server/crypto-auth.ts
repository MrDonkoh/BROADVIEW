import crypto from "crypto";
import type { SessionUser } from "../../types/database";

const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  "broadview-dev-only-insecure-hmac-secret-change-in-production";

export const SESSION_COOKIE_NAME = "broadview_session_token";

/**
 * Generates a high-entropy temporary corporate password for new staff accounts
 * or administrator-initiated password resets.
 */
export function generateTemporaryPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "#!@$%&*";
  const bytes = crypto.randomBytes(10);

  const pick = (charset: string, byte: number) => charset[byte % charset.length]!;

  const core = [
    pick(upper, bytes[0]!),
    pick(lower, bytes[1]!),
    pick(lower, bytes[2]!),
    pick(digits, bytes[3]!),
    pick(digits, bytes[4]!),
    pick(symbols, bytes[5]!),
    pick(upper, bytes[6]!),
    pick(lower, bytes[7]!),
    pick(digits, bytes[8]!),
  ].join("");

  return `Bview${core}`;
}

/**
 * Hashes a password using scrypt with a random 16-byte salt.
 * Stored directly in the tenant's own `users` table — there is no
 * third-party auth provider in the loop.
 */
export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derivedKey}`;
}

/**
 * Constant-time verification of a password against a scrypt hash.
 */
export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuffer = Buffer.from(keyHex, "hex");
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

export interface SignedSessionPayload {
  uid: string;
  username: string;
  role: SessionUser["role"];
  officeId: string;
  employeeId: string;
  iat: number;
  exp: number;
  imp?: boolean;
}

/**
 * Creates an HMAC-SHA256 signed session token.
 */
export function createSignedSessionToken(
  user: SessionUser,
  rememberSession = false,
  options?: { impersonation?: boolean }
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = rememberSession ? 60 * 60 * 24 * 7 : 60 * 60 * 8; // 7 days or 8 hours
  const payload: SignedSessionPayload = {
    uid: user.uid,
    username: user.username,
    role: user.role,
    officeId: user.officeId,
    employeeId: user.employeeId,
    iat: nowSec,
    exp: nowSec + ttlSec,
    ...(options?.impersonation ? { imp: true } : {}),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 signed session token and returns its payload if valid and unexpired.
 */
export function verifySignedSessionToken(
  token: string | undefined | null
): SignedSessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const [encodedPayload, providedSig] = token.split(".");
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encodedPayload)
    .digest("base64url");

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const json = Buffer.from(encodedPayload, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as SignedSessionPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed.uid || !parsed.exp || parsed.exp < nowSec) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

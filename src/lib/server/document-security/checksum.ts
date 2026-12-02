import crypto from "node:crypto";
import type { Readable } from "node:stream";

/**
 * Computes a lowercase hexadecimal SHA-256 digest over a binary Buffer or Uint8Array.
 * Note: SHA-256 proves byte-level integrity and immutability; it does not prove
 * malware clearance or institutional approval.
 */
export function computeSha256HexFromBuffer(
  data: Buffer | Uint8Array
): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/**
 * Computes a lowercase hexadecimal SHA-256 digest and total byte count from a Readable stream,
 * enforcing a strict maximum byte limit to avoid unbounded memory or stream consumption.
 */
export async function computeSha256HexFromStream(
  stream: Readable,
  maxBytes: number
): Promise<{ sha256Hex: string; totalBytes: number }> {
  const hash = crypto.createHash("sha256");
  let totalBytes = 0;

  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.byteLength;
    if (totalBytes > maxBytes) {
      throw new Error(
        `FILE_TOO_LARGE: Stream exceeded maximum allowed size of ${maxBytes} bytes.`
      );
    }
    hash.update(buf);
  }

  return {
    sha256Hex: hash.digest("hex"),
    totalBytes,
  };
}

/**
 * Constant-time verification of two SHA-256 hex digests.
 */
export function verifySha256Digest(
  expectedHex: string,
  actualHex: string
): boolean {
  const a = expectedHex.trim().toLowerCase();
  const b = actualHex.trim().toLowerCase();
  if (a.length !== 64 || b.length !== 64) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

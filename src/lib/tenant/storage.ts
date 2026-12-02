import fs from "fs";
import path from "path";
import crypto from "crypto";

/**
 * Tenant-scoped document vault — adapted from GRIMS's local-disk vault
 * (src/lib/server/storage/local-vault.ts), minus its Google-Drive-for-desktop
 * detection (irrelevant for a multi-tenant server) and its legacy-path
 * fallback (there's no pre-migration data here). Every tenant's files live
 * under their own subdirectory of VAULT_ROOT so a path leak in one tenant's
 * documentId can never read another tenant's files — resolveInsideTenant
 * enforces that on every read/write.
 *
 * Never expose these paths to clients: files are served only through the
 * permission-checked /api/documents/[id]/file route (src/lib/tenant/documents.ts).
 */
export const VAULT_ROOT = process.env.DOCUMENT_VAULT_ROOT
  ? path.resolve(process.env.DOCUMENT_VAULT_ROOT)
  : path.resolve(process.cwd(), ".data", "vault");

function resolveInsideTenant(tenantId: string, relativePath: string): string {
  const tenantRoot = path.resolve(VAULT_ROOT, tenantId);
  const full = path.resolve(tenantRoot, relativePath);
  if (full !== tenantRoot && !full.startsWith(tenantRoot + path.sep)) {
    throw new Error("Rejected storage path outside the tenant's vault.");
  }
  return full;
}

export function sha256Hex(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function writeToTenantVault(
  tenantId: string,
  documentId: string,
  buffer: Buffer
): { storagePath: string; checksumSha256: string } {
  const relativePath = documentId;
  const full = resolveInsideTenant(tenantId, relativePath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buffer, { mode: 0o600 });
  // Read back from disk so the checksum proves what was actually stored.
  const checksumSha256 = sha256Hex(fs.readFileSync(full));
  // storagePath is stored relative to VAULT_ROOT (tenantId/documentId), not
  // the tenant-relative path alone — that's what resolveTenantVaultPath below expects.
  return { storagePath: path.join(tenantId, relativePath), checksumSha256 };
}

export function readFromTenantVault(tenantId: string, storagePath: string): Buffer {
  const relativeToTenant = relativizeStoragePath(tenantId, storagePath);
  const full = resolveInsideTenant(tenantId, relativeToTenant);
  return fs.readFileSync(full);
}

export function statTenantVault(tenantId: string, storagePath: string): { size: number } | null {
  try {
    const relativeToTenant = relativizeStoragePath(tenantId, storagePath);
    const full = resolveInsideTenant(tenantId, relativeToTenant);
    const st = fs.statSync(full);
    return st.isFile() ? { size: st.size } : null;
  } catch {
    return null;
  }
}

export function deleteFromTenantVault(tenantId: string, storagePath: string): boolean {
  try {
    const relativeToTenant = relativizeStoragePath(tenantId, storagePath);
    const full = resolveInsideTenant(tenantId, relativeToTenant);
    if (fs.existsSync(full)) {
      fs.unlinkSync(full);
      return true;
    }
  } catch {
    /* already gone, or outside the vault — nothing to erase */
  }
  return false;
}

/** storagePath is stored as "<tenantId>/<documentId>"; strips the tenant prefix for the resolve calls above. */
function relativizeStoragePath(tenantId: string, storagePath: string): string {
  const prefix = tenantId + path.sep;
  return storagePath.startsWith(prefix) ? storagePath.slice(prefix.length) : storagePath;
}

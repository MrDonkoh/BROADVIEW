import fs from "fs";
import path from "path";
import crypto from "crypto";
import { LEGACY_VAULT_ROOT, VAULT_ROOT } from "./drive-paths";

/**
 * Binary document vault.
 * Files live in Google Drive ("My Drive/GRIMS Vault") when Google Drive for desktop is installed,
 * otherwise under <project>/.data/vault. Older files still in .data/vault are read from there
 * (and copied into the Drive vault) until the one-time migration has copied them all.
 * Never expose these paths to clients: files are served only through the
 * permission-checked /api/documents/[id]/file route.
 */
export { VAULT_ROOT };

function resolveInside(root: string, relativePath: string): string {
  const full = path.resolve(root, relativePath);
  if (!full.startsWith(root + path.sep)) {
    throw new Error("Rejected storage path outside the vault.");
  }
  return full;
}
const resolveInsideVault = (relativePath: string) => resolveInside(VAULT_ROOT, relativePath);

export function sha256Hex(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function writeToLocalVault(
  relativePath: string,
  buffer: Buffer
): {
  storageFileId: string;
  storageFolderId: string;
  storagePath: string;
  checksumSha256: string;
} {
  const full = resolveInsideVault(relativePath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buffer, { mode: 0o600 });
  // Read back from disk so the checksum proves what was actually stored.
  const checksumSha256 = sha256Hex(fs.readFileSync(full));
  return {
    storageFileId: relativePath,
    storageFolderId: path.dirname(relativePath),
    storagePath: relativePath,
    checksumSha256,
  };
}

/**
 * Where a document's file actually sits, and how big it is, without reading it.
 * Lets the preview route stream the file and answer range requests instead of
 * loading every byte into memory first.
 */
export function statLocalVault(
  relativePath: string
): { fullPath: string; size: number; mtimeMs: number } | null {
  const roots = VAULT_ROOT === LEGACY_VAULT_ROOT ? [VAULT_ROOT] : [VAULT_ROOT, LEGACY_VAULT_ROOT];
  for (const root of roots) {
    try {
      const full = resolveInside(root, relativePath);
      const st = fs.statSync(full);
      if (st.isFile()) return { fullPath: full, size: st.size, mtimeMs: st.mtimeMs };
    } catch {
      /* not in this root — try the next one */
    }
  }
  return null;
}

/**
 * Erases a document's file from the vault, and from the older local vault when a copy
 * is still there. Used only by permanent deletion, which cannot be undone.
 * Returns true when at least one copy was removed.
 */
export function deleteFromLocalVault(relativePath: string): boolean {
  const roots = VAULT_ROOT === LEGACY_VAULT_ROOT ? [VAULT_ROOT] : [VAULT_ROOT, LEGACY_VAULT_ROOT];
  let removed = false;
  for (const root of roots) {
    try {
      const full = resolveInside(root, relativePath);
      if (fs.existsSync(full)) {
        fs.unlinkSync(full);
        removed = true;
      }
    } catch {
      /* path outside the vault, or the file is already gone — nothing to erase */
    }
  }
  return removed;
}

export function readFromLocalVault(relativePath: string): Buffer | null {
  const full = resolveInsideVault(relativePath);
  if (fs.existsSync(full)) return fs.readFileSync(full);
  if (VAULT_ROOT === LEGACY_VAULT_ROOT) return null;
  // Not yet migrated: read the older local copy and copy it into the Drive vault.
  const legacy = resolveInside(LEGACY_VAULT_ROOT, relativePath);
  if (!fs.existsSync(legacy)) return null;
  const buf = fs.readFileSync(legacy);
  try {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, buf, { mode: 0o600 });
  } catch {
    /* Drive not writable right now — still serve the local copy */
  }
  return buf;
}

import fs from "fs";
import os from "os";
import path from "path";

/**
 * Where GRIMS keeps documents and backups.
 * If Google Drive for desktop is installed, uses "My Drive/GRIMS Vault" and "My Drive/GRIMS Backups".
 * Override with GRIMS_DRIVE_DIR (folder that will contain both), or GRIMS_DRIVE_ACCOUNT (email) to pick an account.
 */
export const LEGACY_VAULT_ROOT = path.resolve(process.cwd(), ".data", "vault");
export const DATA_DIR = path.resolve(process.cwd(), ".data");

export function detectGoogleDrive(): string | null {
  const override = process.env.GRIMS_DRIVE_DIR?.trim();
  if (override) return fs.existsSync(override) ? path.resolve(override) : null;
  const base = path.join(os.homedir(), "Library", "CloudStorage");
  try {
    const want = process.env.GRIMS_DRIVE_ACCOUNT?.trim().toLowerCase();
    const accounts = fs.readdirSync(base).filter((n) => n.startsWith("GoogleDrive-"));
    const pick = (want && accounts.find((a) => a.toLowerCase().includes(want))) || accounts[0];
    if (!pick) return null;
    for (const sub of ["My Drive", "Mon Drive", "Meine Ablage"]) {
      const p = path.join(base, pick, sub);
      if (fs.existsSync(p)) return p;
    }
  } catch {
    /* no Google Drive */
  }
  return null;
}

const DRIVE = detectGoogleDrive();

export const DRIVE_ROOT = DRIVE;
export const VAULT_ROOT = DRIVE ? path.join(DRIVE, "GRIMS Vault") : LEGACY_VAULT_ROOT;
export const BACKUP_ROOT = DRIVE ? path.join(DRIVE, "GRIMS Backups") : null;

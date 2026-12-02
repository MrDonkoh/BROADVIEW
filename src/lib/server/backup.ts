/**
 * Daily backups of the GRIMS database to Google Drive ("My Drive/GRIMS Backups/YYYY-MM-DD").
 * Each JSON data file is checked (must parse) and saved gzip-compressed. Keeps the last 30 days.
 * Also performs the one-time copy of older documents from .data/vault into the Drive vault.
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { BACKUP_ROOT, DATA_DIR, DRIVE_ROOT, LEGACY_VAULT_ROOT, VAULT_ROOT } from "./storage/drive-paths";

const KEEP_DAYS = 30;
const STATUS_FILE = path.join(DATA_DIR, "backup-status.json");

export type BackupStatus = {
  driveFound: boolean;
  driveRoot: string | null;
  vaultRoot: string;
  backupRoot: string | null;
  lastBackupAt: string | null;
  lastBackupFolder: string | null;
  lastBackupBytes: number | null;
  lastError: string | null;
  vaultMigration: { copied: number; skipped: number; at: string } | null;
};

function readStatus(): BackupStatus {
  let s: Partial<BackupStatus> = {};
  try { s = JSON.parse(fs.readFileSync(STATUS_FILE, "utf8")); } catch { /* none yet */ }
  return {
    lastBackupAt: null, lastBackupFolder: null, lastBackupBytes: null, lastError: null, vaultMigration: null, ...s,
    driveFound: !!DRIVE_ROOT, driveRoot: DRIVE_ROOT, vaultRoot: VAULT_ROOT, backupRoot: BACKUP_ROOT,
  };
}
function writeStatus(s: BackupStatus) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(STATUS_FILE, JSON.stringify(s, null, 2)); } catch { /* ignore */ }
}
export const getBackupStatus = readStatus;

const today = () => new Date().toISOString().slice(0, 10);

export async function runBackup(reason = "scheduled"): Promise<BackupStatus> {
  const status = readStatus();
  if (!BACKUP_ROOT) {
    status.lastError = "Google Drive for desktop was not found on this computer — no backup made.";
    writeStatus(status);
    return status;
  }
  try {
    const folder = path.join(BACKUP_ROOT, today());
    fs.mkdirSync(folder, { recursive: true });
    let bytes = 0;
    const files = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith(".json") && f !== "backup-status.json");
    for (const f of files) {
      let raw = "";
      for (let attempt = 0; attempt < 5; attempt++) {
        raw = fs.readFileSync(path.join(DATA_DIR, f), "utf8");
        try { JSON.parse(raw); break; } catch { raw = ""; await new Promise((r) => setTimeout(r, 500)); }
      }
      if (!raw) throw new Error(`${f} could not be read cleanly (it was being saved). Try again.`);
      const gz = zlib.gzipSync(Buffer.from(raw, "utf8"), { level: 9 });
      const tmp = path.join(folder, `${f}.gz.tmp`);
      fs.writeFileSync(tmp, gz);
      fs.renameSync(tmp, path.join(folder, `${f}.gz`));
      bytes += gz.length;
    }
    fs.writeFileSync(path.join(folder, "README.txt"),
      `GRIMS backup ${new Date().toISOString()} (${reason}).\nFiles are gzip-compressed copies of the .data folder. To restore: stop GRIMS, unzip each .gz into ~/Documents/grims/.data, start GRIMS.\nDocuments are stored separately in "GRIMS Vault".\n`);
    // keep the last KEEP_DAYS daily folders
    const days = fs.readdirSync(BACKUP_ROOT).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    for (const d of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) {
      fs.rmSync(path.join(BACKUP_ROOT, d), { recursive: true, force: true });
    }
    Object.assign(status, { lastBackupAt: new Date().toISOString(), lastBackupFolder: folder, lastBackupBytes: bytes, lastError: null });
  } catch (e) {
    status.lastError = e instanceof Error ? e.message : String(e);
  }
  writeStatus(status);
  return status;
}

/** One-time copy of documents from .data/vault into the Drive vault (never deletes the originals). */
export function migrateVault() {
  if (VAULT_ROOT === LEGACY_VAULT_ROOT || !fs.existsSync(LEGACY_VAULT_ROOT)) return;
  const status = readStatus();
  if (status.vaultMigration) return;
  let copied = 0, skipped = 0;
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const src = path.join(dir, e.name);
      if (e.isDirectory()) { walk(src); continue; }
      const dest = path.join(VAULT_ROOT, path.relative(LEGACY_VAULT_ROOT, src));
      if (fs.existsSync(dest)) { skipped++; continue; }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
      copied++;
    }
  };
  try {
    fs.mkdirSync(VAULT_ROOT, { recursive: true });
    walk(LEGACY_VAULT_ROOT);
    status.vaultMigration = { copied, skipped, at: new Date().toISOString() };
  } catch (e) {
    status.lastError = `Vault copy to Google Drive: ${e instanceof Error ? e.message : e}`;
  }
  writeStatus(status);
}

let started = false;
/** Called once when the server starts: copy documents, then back up daily. */
export function startBackupScheduler() {
  if (started) return;
  started = true;
  const tick = async () => {
    const s = readStatus();
    if (BACKUP_ROOT && (!s.lastBackupAt || s.lastBackupAt.slice(0, 10) !== today())) await runBackup("daily");
  };
  setTimeout(() => { migrateVault(); void tick(); }, 60_000);
  setInterval(() => { void tick(); }, 60 * 60_000).unref?.();
}

export const dynamic = "force-dynamic";
export const maxDuration = 300;
import { NextRequest, NextResponse } from "next/server";
import { getBackupStatus, migrateVault, runBackup } from "@/lib/server/backup";
import { appendAuditLog } from "@/lib/server/db";
import { requireUser } from "../../ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/system/backup — where documents live and when the last Google Drive backup ran. */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const s = getBackupStatus();
  const isAdmin = user.role === "SYSTEM_ADMIN";
  return NextResponse.json({ ok: true, isAdmin, ...s, ...(isAdmin ? {} : { driveRoot: null, vaultRoot: null, backupRoot: null, lastBackupFolder: null }) });
}

/** POST /api/system/backup — System Administrators: back up now. */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  if (user.role !== "SYSTEM_ADMIN") return NextResponse.json({ ok: false, message: "Only System Administrators can run backups." }, { status: 403 });
  migrateVault();
  const s = await runBackup(`manual by ${user.fullName}`);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "SYSTEM_BACKUP",
    recordReference: "system/backup",
    summary: s.lastError ? `${user.fullName} tried a backup: ${s.lastError}` : `${user.fullName} backed up the GRIMS database to Google Drive (${s.lastBackupFolder?.split("/").pop()}).`,
  });
  return NextResponse.json({ ok: !s.lastError, message: s.lastError || "Backup saved to Google Drive.", ...s });
}

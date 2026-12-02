export const maxDuration = 60;
export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { confirmDocumentBinaryStorageCommitted, uploadDocumentRecord } from "@/lib/server/db";
import { writeToLocalVault } from "@/lib/server/storage/local-vault";
import type { DocumentCategory } from "@/types/database";
import { requireUser } from "../../ledger/_shared";

import { readUploadLog as readLog, writeUploadLog as writeLog } from "@/lib/server/offline-activity";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/**
 * POST /api/offline/document — sync ONE document captured offline.
 * Goes through exactly the same security checks as a normal upload; it then waits for approval online.
 */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({}));
  const uploadId = String(b.uploadId || "");
  if (!/^offdoc-[A-Za-z0-9-]{6,80}$/.test(uploadId)) return NextResponse.json({ ok: false, message: "Invalid upload id." }, { status: 400 });
  const log = readLog();
  if (log[uploadId]) return NextResponse.json({ ok: true, duplicate: true, documentId: log[uploadId] });
  if (!String(b.title || "").trim() || !b.category || typeof b.fileContentBase64 !== "string") {
    return NextResponse.json({ ok: false, message: "Title, category and file are required." }, { status: 400 });
  }
  const fileBuffer = Buffer.from(b.fileContentBase64, "base64");
  const result = await uploadDocumentRecord(user, {
    title: String(b.title),
    category: b.category as DocumentCategory,
    description: `${String(b.description || "").trim() ? `${String(b.description).trim()} — ` : ""}Captured offline on ${String(b.capturedAt || "").slice(0, 16).replace("T", " ")} and synced`,
    fileName: String(b.fileName || "Offline_Upload.pdf"),
    fileType: b.fileType,
    fileSizeBytes: fileBuffer.length,
    officeId: user.officeId,
    clientReference: b.clientReference || null,
    loanReference: b.loanReference || null,
    fileBuffer,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, message: result.message, rejected: result.status < 500 }, { status: result.status });
  }
  let doc = result.document;
  if (doc.uploadStatus === "UPLOADING" && doc.storagePath) {
    const stored = writeToLocalVault(doc.storagePath, fileBuffer);
    const committed = await confirmDocumentBinaryStorageCommitted({
      documentId: doc.id, storageProvider: "LOCAL_VAULT", storageFileId: stored.storageFileId,
      storageFolderId: stored.storageFolderId, storagePath: stored.storagePath, verifiedChecksumSha256: stored.checksumSha256,
    });
    if (!committed.ok) return NextResponse.json({ ok: false, message: committed.message }, { status: committed.status });
    doc = committed.document;
  }
  log[uploadId] = doc.id;
  writeLog(log);
  return NextResponse.json({ ok: true, documentId: doc.id, documentCode: (doc as unknown as { documentCode?: string }).documentCode || null, quarantined: result.quarantined ?? false });
}

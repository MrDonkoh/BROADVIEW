export const dynamic = "force-dynamic";
export const maxDuration = 120;

import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import {
  loadDatabaseState,
  manageQuarantinedDocumentByAdmin,
} from "@/lib/server/db";
import { readFromLocalVault } from "@/lib/server/storage/local-vault";
import { ClamAvInstreamAdapter } from "@/lib/server/document-security/antivirus-adapter";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../../lib/server/legacy-store-guard";

/**
 * POST /api/documents/:id/quarantine
 * Body: { operation: "RESCAN_AND_RELEASE" | "PURGE_QUARANTINED", remarks: string }
 *
 * SYSTEM_ADMIN only (enforced inside manageQuarantinedDocumentByAdmin, which also
 * writes the audit log). Release requires a verified CLEAN ClamAV result.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }

  const { id } = await params;
  let body: { operation?: string; remarks?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* empty body */
  }

  const operation = body.operation;
  if (operation !== "RESCAN_AND_RELEASE" && operation !== "PURGE_QUARANTINED") {
    return NextResponse.json(
      { ok: false, message: "Unknown quarantine operation." },
      { status: 400 }
    );
  }
  const remarks = (body.remarks || "").trim();
  if (remarks.length < 5) {
    return NextResponse.json(
      { ok: false, message: "Please enter remarks (at least 5 characters) for the audit log." },
      { status: 400 }
    );
  }

  let fileBuffer: Buffer | undefined;
  if (operation === "RESCAN_AND_RELEASE") {
    const doc = loadDatabaseState().documents.find((d) => d.id === id);
    if (!doc) {
      return NextResponse.json(
        { ok: false, message: "Document not found." },
        { status: 404 }
      );
    }
    if (!doc.storageFileId) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "No stored file exists for this record, so it cannot be rescanned. Purge it and ask for a re-upload.",
        },
        { status: 409 }
      );
    }
    let bytes: Buffer | null = null;
    try {
      bytes = readFromLocalVault(doc.storageFileId);
    } catch {
      bytes = null;
    }
    if (!bytes) {
      return NextResponse.json(
        { ok: false, message: "The stored quarantined file could not be found on disk." },
        { status: 404 }
      );
    }
    fileBuffer = bytes;
  }

  const result = await manageQuarantinedDocumentByAdmin(user, {
    documentId: id,
    operation,
    remarks,
    fileBuffer,
    scannerAdapter: new ClamAvInstreamAdapter({ timeoutMs: 60000 }),
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, message: result.message },
      { status: result.status }
    );
  }
  return NextResponse.json({ ok: true, document: result.document });
}

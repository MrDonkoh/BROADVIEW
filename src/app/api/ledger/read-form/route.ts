export const dynamic = "force-dynamic";
export const maxDuration = 120;
import { NextRequest, NextResponse } from "next/server";
import { canEditLedgerLoans } from "@/lib/server/ledger-store";
import { readLoanForm } from "@/lib/server/loan-form-reader";
import { checkDocumentPreviewAndDownloadGate } from "@/lib/server/db";
import { readFromLocalVault } from "@/lib/server/storage/local-vault";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/**
 * POST /api/ledger/read-form
 * Body: { documentId } to read a Document Vault file, or
 *       { fileName, fileType, fileContentBase64 } for a direct upload.
 * Returns suggested loan fields for staff to review — nothing is saved here.
 */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  if (!canEditLedgerLoans(user)) {
    return NextResponse.json({ ok: false, message: "Your role cannot add loans to the ledger." }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  let buffer: Buffer | null = null;
  let mimeType = "";
  let fileName = "";
  let source: { documentId: string; documentCode: string; title: string } | null = null;

  if (body.documentId) {
    const gate = await checkDocumentPreviewAndDownloadGate(user, { documentId: String(body.documentId), mode: "PREVIEW" });
    if (!gate.ok) return NextResponse.json({ ok: false, message: gate.message }, { status: gate.status });
    const doc = gate.document;
    if (!doc.storageFileId) return NextResponse.json({ ok: false, message: "This document has no stored file." }, { status: 404 });
    buffer = readFromLocalVault(doc.storageFileId);
    if (!buffer) return NextResponse.json({ ok: false, message: "The stored file for this document could not be found." }, { status: 404 });
    mimeType = doc.fileType || "";
    fileName = doc.fileName || "";
    source = { documentId: doc.id, documentCode: doc.documentCode, title: doc.title };
  } else if (typeof body.fileContentBase64 === "string") {
    buffer = Buffer.from(body.fileContentBase64, "base64");
    mimeType = String(body.fileType || "");
    fileName = String(body.fileName || "form");
  }
  if (!buffer || buffer.byteLength < 32) {
    return NextResponse.json({ ok: false, message: "No form file was received." }, { status: 400 });
  }
  if (buffer.byteLength > 20 * 1024 * 1024) {
    return NextResponse.json({ ok: false, message: "The form is too large to read (max 20 MB)." }, { status: 413 });
  }
  try {
    const fields = await readLoanForm(buffer, mimeType, fileName, user.uid);
    return NextResponse.json({ ok: true, fields, source });
  } catch (e) {
    let msg = e instanceof Error ? e.message : "The form could not be read.";
    if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(msg)) {
      msg = "Could not reach the form-reading service (Google Gemini). Check the internet connection and try again.";
    } else if (/API key|PERMISSION_DENIED|401|403/i.test(msg)) {
      msg = "The Gemini API key was rejected. Check GEMINI_API_KEY in .env.local.";
    } else if (/not found|404/i.test(msg) && /model/i.test(msg)) {
      msg = "The Gemini model name is not available. Set GEMINI_MODEL in .env.local (e.g. a current 'flash' model).";
    }
    return NextResponse.json({ ok: false, message: msg }, { status: 422 });
  }
}

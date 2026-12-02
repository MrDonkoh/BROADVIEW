export const dynamic = "force-dynamic";
export const maxDuration = 120;

import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import {
  checkDocumentPreviewAndDownloadGate,
  setDocumentCaseSummary,
} from "@/lib/server/db";
import { readFromLocalVault } from "@/lib/server/storage/local-vault";
import { readLoanForm } from "@/lib/server/loan-form-reader";
import type { DocumentCaseSummary } from "@/types/database";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../../lib/server/legacy-store-guard";

/**
 * POST /api/documents/<id>/case-summary
 * Reads the loan form stored against this document and files the key details on the
 * record, so staff opening the case see them without paging through the scan.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 });
  }

  const { id } = await params;
  // The same gate that guards previews: office isolation, quarantine and scan policy.
  const gate = await checkDocumentPreviewAndDownloadGate(user, {
    documentId: id,
    mode: "PREVIEW",
  });
  if (!gate.ok) {
    return NextResponse.json({ ok: false, message: gate.message }, { status: gate.status });
  }

  const doc = gate.document;
  if (!doc.storageFileId) {
    return NextResponse.json(
      { ok: false, message: "No stored file exists for this record." },
      { status: 404 }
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
      { ok: false, message: "The stored file could not be found." },
      { status: 404 }
    );
  }

  let extraction;
  try {
    extraction = await readLoanForm(
      bytes,
      doc.fileType || "application/pdf",
      doc.fileName || "document.pdf",
      user.uid
    );
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        message: e instanceof Error ? e.message : "The form could not be read.",
      },
      { status: 422 }
    );
  }

  const summary: DocumentCaseSummary = {
    ...extraction,
    readAt: new Date().toISOString(),
    readByName: user.fullName,
  };

  const saved = await setDocumentCaseSummary(user, id, summary);
  if (!saved.ok) {
    return NextResponse.json({ ok: false, message: saved.message }, { status: saved.status });
  }
  return NextResponse.json({ ok: true, caseSummary: saved.document.caseSummary });
}

/** PATCH — a member of staff corrects what was read off the form. */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 });
  }
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { caseSummary?: Partial<DocumentCaseSummary> };
  if (!body.caseSummary || typeof body.caseSummary !== "object") {
    return NextResponse.json({ ok: false, message: "No case summary was sent." }, { status: 400 });
  }

  const gate = await checkDocumentPreviewAndDownloadGate(user, {
    documentId: id,
    mode: "PREVIEW",
  });
  if (!gate.ok) {
    return NextResponse.json({ ok: false, message: gate.message }, { status: gate.status });
  }

  const existing = gate.document.caseSummary;
  const merged = {
    ...(existing || {}),
    ...body.caseSummary,
    readAt: existing?.readAt || new Date().toISOString(),
    readByName: existing?.readByName ?? null,
  } as DocumentCaseSummary;

  const saved = await setDocumentCaseSummary(user, id, merged, { edited: true });
  if (!saved.ok) {
    return NextResponse.json({ ok: false, message: saved.message }, { status: saved.status });
  }
  return NextResponse.json({ ok: true, caseSummary: saved.document.caseSummary });
}

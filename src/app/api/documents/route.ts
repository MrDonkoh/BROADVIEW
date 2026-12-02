// Increase body parser and duration limits for document uploads
export const maxDuration = 60;
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import {
  appendAuditLog,
  confirmDocumentBinaryStorageCommitted,
  getScopedOperationalSnapshot,
  mutateDocumentByAuthorizerOrAdmin,
  uploadDocumentRecord,
} from "@/lib/server/db";
import {
  AuthorizationDecisionType,
  DocumentCategory,
} from "@/types/database";
import { detectForbiddenClientDocumentFields } from "@/lib/server/rbac";
import { writeToLocalVault } from "@/lib/server/storage/local-vault";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../lib/server/legacy-store-guard";

export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }
  const officeFilter = req.nextUrl.searchParams.get("officeId");
  try {
    const snapshot = getScopedOperationalSnapshot(user, officeFilter);
    return NextResponse.json({
      ok: true,
      documents: snapshot.documents,
      authorizations: snapshot.authorizations,
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Forbidden office access.";
    await appendAuditLog({
      userId: user.uid,
      staffId: user.employeeId,
      userName: user.fullName,
      userRole: user.role,
      officeId: user.officeId,
      officeName: user.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `offices/${officeFilter || "UNKNOWN"}/documents`,
      summary: `Blocked cross-office document query attempt by ${user.fullName} (${user.officeId}) requesting office '${officeFilter}'.`,
    });
    return NextResponse.json(
      {
        ok: false,
        message: msg,
      },
      { status: 403 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        message:
          "The upload could not be read. The file may be too large (maximum 50 MB) or the request was cut off.",
      },
      { status: 413 }
    );
  }
  const forbiddenFields = detectForbiddenClientDocumentFields(rawBody);
  if (forbiddenFields.length > 0) {
    await appendAuditLog({
      userId: user.uid,
      staffId: user.employeeId,
      userName: user.fullName,
      userRole: user.role,
      officeId: user.officeId,
      officeName: user.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: "documents/create",
      summary: `Blocked attempt by ${user.fullName} (${user.role}, ${user.officeName}) to inject server-authoritative document fields [${forbiddenFields.join(
        ", "
      )}] during upload.`,
    });
    return NextResponse.json(
      {
        ok: false,
        message: `Forbidden: Client cannot supply server-authoritative fields (${forbiddenFields.join(
          ", "
        )}).`,
      },
      { status: 403 }
    );
  }

  const body = rawBody as {
    title?: string;
    category?: DocumentCategory;
    description?: string;
    fileName?: string;
    fileType?: string;
    fileSizeBytes?: number;
    officeId?: string;
    clientReference?: string | null;
    loanReference?: string | null;
    productCode?: string | null;
    fileContentBase64?: string;
  };

  if (!body.title?.trim() || !body.category) {
    return NextResponse.json(
      {
        ok: false,
        message: "Document title and category are required.",
      },
      { status: 400 }
    );
  }

  let fileBuffer: Buffer | undefined;
  if (typeof body.fileContentBase64 === "string") {
    fileBuffer = Buffer.from(body.fileContentBase64, "base64");
  }

  const result = await uploadDocumentRecord(user, {
    title: body.title,
    category: body.category,
    description: body.description || "Uploaded via GRIMS Document Vault",
    fileName: body.fileName || "Document_Submission.pdf",
    fileType: body.fileType,
    fileSizeBytes: body.fileSizeBytes,
    officeId: body.officeId,
    clientReference: body.clientReference,
    loanReference: body.loanReference,
    productCode: body.productCode,
    fileBuffer,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        message: result.message,
        failureCode: result.failureCode ?? null,
      },
      { status: result.status }
    );
  }

  let finalDocument = result.document;
  if (
    fileBuffer &&
    result.document.uploadStatus === "UPLOADING" &&
    result.document.storagePath
  ) {
    try {
      const stored = writeToLocalVault(result.document.storagePath, fileBuffer);
      const committed = await confirmDocumentBinaryStorageCommitted({
        documentId: result.document.id,
        storageProvider: "LOCAL_VAULT",
        storageFileId: stored.storageFileId,
        storageFolderId: stored.storageFolderId,
        storagePath: stored.storagePath,
        verifiedChecksumSha256: stored.checksumSha256,
      });
      if (!committed.ok) {
        return NextResponse.json(
          { ok: false, message: committed.message },
          { status: committed.status }
        );
      }
      finalDocument = committed.document;
    } catch {
      return NextResponse.json(
        {
          ok: false,
          message:
            "The file passed validation but could not be saved to storage. Please try again.",
        },
        { status: 500 }
      );
    }
  }

  // Read the loan form into a case summary once the upload is safely stored. This runs
  // after the reply so the upload is never held up by it; GRIMS runs as a long-lived
  // server, so the work finishes in the background and the summary is there when the
  // document is opened. Staff can also run it by hand from the document.
  if (
    fileBuffer &&
    finalDocument.uploadStatus === "COMPLETED" &&
    !finalDocument.isQuarantined &&
    process.env.GEMINI_API_KEY
  ) {
    const doc = finalDocument;
    void (async () => {
      try {
        const { readLoanForm } = await import("@/lib/server/loan-form-reader");
        const { setDocumentCaseSummary } = await import("@/lib/server/db");
        const extraction = await readLoanForm(
          fileBuffer,
          doc.fileType || "application/pdf",
          doc.fileName || "document.pdf",
          user.uid
        );
        await setDocumentCaseSummary(user, doc.id, {
          ...extraction,
          readAt: new Date().toISOString(),
          readByName: null,
        });
      } catch {
        /* Not every upload is a loan form. Staff can run it by hand if it is. */
      }
    })();
  }

  return NextResponse.json({
    ok: true,
    document: finalDocument,
    quarantined: result.quarantined ?? false,
  });
}

export async function PATCH(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        message:
          "The request could not be read. Please try again.",
      },
      { status: 400 }
    );
  }
  const forbiddenFields = detectForbiddenClientDocumentFields(rawBody);
  if (forbiddenFields.length > 0) {
    await appendAuditLog({
      userId: user.uid,
      staffId: user.employeeId,
      userName: user.fullName,
      userRole: user.role,
      officeId: user.officeId,
      officeName: user.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `documents/${String(rawBody.documentId || "UNKNOWN")}`,
      summary: `Blocked attempt by ${user.fullName} (${user.role}, ${user.officeName}) to directly modify server-authoritative document fields [${forbiddenFields.join(
        ", "
      )}].`,
    });
    return NextResponse.json(
      {
        ok: false,
        message: `Forbidden: Client cannot directly modify server-authoritative fields (${forbiddenFields.join(
          ", "
        )}).`,
      },
      { status: 403 }
    );
  }

  const body = rawBody as {
    documentId?: string;
    decision?: AuthorizationDecisionType | "HARD_DELETE";
    remarks?: string;
    updatedTitle?: string;
    updatedDescription?: string;
    updatedCategory?: DocumentCategory;
    overrideRetention?: boolean;
  };

  if (!body.documentId || !body.decision) {
    return NextResponse.json(
      {
        ok: false,
        message: "Document ID and authorization decision are required.",
      },
      { status: 400 }
    );
  }

  const result = await mutateDocumentByAuthorizerOrAdmin(user, {
    documentId: body.documentId,
    decision: body.decision,
    remarks: body.remarks || "",
    updatedTitle: body.updatedTitle,
    updatedDescription: body.updatedDescription,
    updatedCategory: body.updatedCategory,
    overrideRetention: body.overrideRetention === true,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, message: result.message },
      { status: result.status }
    );
  }

  return NextResponse.json({
    ok: true,
    document: result.document,
    authorization: result.authorization,
  });
}

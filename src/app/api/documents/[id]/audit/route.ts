export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../../lib/server/legacy-store-guard";

import {
  getScopedOperationalSnapshot,
  loadDatabaseState,
} from "@/lib/server/db";

/**
 * GET /api/documents/:id/audit
 * Returns the document record, its authorization decisions and its complete
 * audit trail — only if the document is inside the caller's permitted office scope.
 */
export async function GET(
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

  let scoped;
  try {
    scoped = getScopedOperationalSnapshot(user, null);
  } catch {
    return NextResponse.json(
      { ok: false, message: "Access denied." },
      { status: 403 }
    );
  }

  const document = scoped.documents.find(
    (d) => d.id === id || d.documentCode === id
  );
  if (!document) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Document not found, or it is outside your permitted office scope.",
      },
      { status: 404 }
    );
  }

  const db = loadDatabaseState();
  const matchesDoc = (ref: unknown, after: unknown) => {
    const r = String(ref || "");
    if (r.includes(document.id) || r.includes(document.documentCode)) return true;
    const a = (after || {}) as Record<string, unknown>;
    return (
      a.documentCode === document.documentCode || a.documentId === document.id
    );
  };

  const auditTrail = (db.auditLogs || [])
    .filter((l) => l && matchesDoc(l.recordReference, l.metadata?.after))
    .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));

  const authorizations = (db.authorizations || [])
    .filter(
      (a) =>
        a.documentId === document.id || a.documentCode === document.documentCode
    )
    .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));

  return NextResponse.json({
    ok: true,
    document,
    auditTrail,
    authorizations,
  });
}

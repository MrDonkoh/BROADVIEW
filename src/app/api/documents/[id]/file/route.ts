export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { getDocumentForDownload } from "@/lib/tenant/documents";
import { requireUser } from "../../../ledger/_shared";

/** GET /api/documents/:id/file — streams the file (permission-checked; storagePath is never exposed) */
export const GET = withTenantContext(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const { id } = await params;
  const db = getTenantDb();
  const r = await getDocumentForDownload(db, user, id);
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return new NextResponse(new Uint8Array(r.buffer), {
    status: 200,
    headers: {
      "Content-Type": r.mimeType,
      "Content-Disposition": `inline; filename="${encodeURIComponent(r.fileName)}"`,
      "Cache-Control": "private, no-store",
    },
  });
});

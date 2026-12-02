export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { getClientDetail, updateClient } from "@/lib/tenant/clients";
import { requireUser } from "../../_shared";

/** GET /api/ledger/clients/:id */
export const GET = withTenantContext(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const { id } = await params;
  const db = getTenantDb();
  const detail = await getClientDetail(db, user, id);
  if (!detail) return NextResponse.json({ ok: false, message: "Client not found in your office scope." }, { status: 404 });
  return NextResponse.json({ ok: true, ...detail });
});

/** PATCH /api/ledger/clients/:id — edit client fields */
export const PATCH = withTenantContext(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r = await updateClient(db, user, id, body);
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, client: r.client });
});

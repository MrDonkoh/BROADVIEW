export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { createClient, listClientsForTenant } from "@/lib/tenant/clients";
import { requireUser } from "../_shared";

/** GET /api/ledger/clients?q=&officeId=&groupId=&status= */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const sp = new URL(req.url).searchParams;
  const db = getTenantDb();
  const result = await listClientsForTenant(db, user, {
    q: sp.get("q") || "",
    officeId: sp.get("officeId"),
    groupId: sp.get("groupId"),
    status: sp.get("status"),
    limit: Math.min(Number(sp.get("limit") || 200), 3000),
  });
  return NextResponse.json({ ok: true, ...result });
});

/** POST /api/ledger/clients — register a new client */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r = await createClient(db, user, {
    fullName: String(body.fullName || ""),
    phone: String(body.phone || ""),
    officeId: body.officeId ?? null,
    contactPerson: body.contactPerson ?? null,
    gender: body.gender ?? null,
    ghanaCardNumberMasked: body.ghanaCardNumberMasked ?? null,
    tradeSector: body.tradeSector ?? null,
    guarantorName: body.guarantorName ?? null,
    guarantorPhone: body.guarantorPhone ?? null,
    groupId: body.groupId ?? null,
    municipalDistrict: body.municipalDistrict ?? null,
    constituency: body.constituency ?? null,
    location: body.location ?? null,
    kycStatus: body.kycStatus ?? null,
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, client: r.client });
});

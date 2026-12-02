export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { createOffice, listOfficesForTenant, updateOffice } from "@/lib/tenant/offices";
import { requireUser } from "../ledger/_shared";

/** GET /api/offices */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const db = getTenantDb();
  const result = await listOfficesForTenant(db, user);
  return NextResponse.json({ ok: true, ...result });
});

/** POST /api/offices — create a new district office */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r = await createOffice(db, user, {
    officeName: String(body.officeName || ""),
    officeCode: String(body.officeCode || ""),
    location: String(body.location || ""),
    contactPhone: body.contactPhone ?? null,
    officeAdministratorId: body.officeAdministratorId ?? null,
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, office: r.office });
});

/** PUT /api/offices — { id, ...updateFields } */
export const PUT = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r = await updateOffice(db, user, String(body.id || ""), {
    officeName: body.officeName,
    location: body.location,
    contactPhone: body.contactPhone,
    officeStatus: body.officeStatus,
    officeAdministratorId: body.officeAdministratorId,
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, office: r.office });
});

export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import {
  createStaffAccount,
  deactivateStaffAccount,
  listStaffForTenant,
  resetStaffPassword,
  toSafeStaff,
  updateStaffAccount,
} from "@/lib/tenant/staff";
import type { AuthorizerSlot } from "@/types/database";
import { requireUser } from "../ledger/_shared";

/** GET /api/staff?q=&officeId=&status= */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const sp = new URL(req.url).searchParams;
  const db = getTenantDb();
  const result = await listStaffForTenant(db, user, {
    q: sp.get("q") || "",
    officeId: sp.get("officeId"),
    status: sp.get("status"),
  });
  return NextResponse.json({ ok: true, ...result });
});

/** POST /api/staff — create a new staff account (returns a one-time temp password) */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r = await createStaffAccount(db, user, {
    username: String(body.username || ""),
    fullName: String(body.fullName || ""),
    employeeId: String(body.employeeId || ""),
    officeId: String(body.officeId || ""),
    position: String(body.position || ""),
    role: body.role,
    authorizerSlot: body.authorizerSlot != null ? (Number(body.authorizerSlot) as AuthorizerSlot) : null,
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, staff: toSafeStaff(r.staff), temporaryPassword: r.temporaryPassword });
});

/**
 * PATCH /api/staff — { id, action: "update" | "reset-password" | "deactivate", ...updateFields }
 * A single verb carrying three actions, since they share the same staffId-scoped auth/lookup.
 */
export const PATCH = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "");
  const db = getTenantDb();

  if (body.action === "reset-password") {
    const r = await resetStaffPassword(db, user, id);
    if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
    return NextResponse.json({ ok: true, staff: toSafeStaff(r.staff), temporaryPassword: r.temporaryPassword });
  }

  if (body.action === "deactivate") {
    const r = await deactivateStaffAccount(db, user, id);
    if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
    return NextResponse.json({ ok: true, staff: toSafeStaff(r.staff) });
  }

  const r = await updateStaffAccount(db, user, id, {
    role: body.role,
    officeId: body.officeId,
    position: body.position,
    status: body.status,
    authorizerSlot: body.authorizerSlot != null ? (Number(body.authorizerSlot) as AuthorizerSlot) : undefined,
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, staff: toSafeStaff(r.staff) });
});

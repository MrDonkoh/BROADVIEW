import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import {
  appendAuditLog,
  createOrUpdateOfficeByAdmin,
  reorderOfficesByAdmin,
  getScopedOperationalSnapshot,
} from "@/lib/server/db";
import { OfficeStatus } from "@/types/database";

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
      offices: snapshot.offices,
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
      recordReference: `offices/${officeFilter || "UNKNOWN"}`,
      summary: `Blocked cross-office query attempt by ${user.fullName} (${user.officeId}) requesting office '${officeFilter}'.`,
    });
    return NextResponse.json(
      { ok: false, message: msg },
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

  const body = (await req.json()) as {
    id?: string;
    officeName?: string;
    officeCode?: string;
    location?: string;
    officeAdministratorId?: string | null;
    officeStatus?: OfficeStatus;
    contactPhone?: string;
  };

  if (!body.officeName?.trim() || !body.officeCode?.trim() || !body.location?.trim()) {
    return NextResponse.json(
      {
        ok: false,
        message: "Office name, office code, and physical location are required.",
      },
      { status: 400 }
    );
  }

  const result = await createOrUpdateOfficeByAdmin(user, {
    id: body.id,
    officeName: body.officeName,
    officeCode: body.officeCode,
    location: body.location,
    officeAdministratorId: body.officeAdministratorId,
    officeStatus: body.officeStatus,
    contactPhone: body.contactPhone,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, message: result.message },
      { status: result.status }
    );
  }

  return NextResponse.json({
    ok: true,
    office: result.office,
    created: result.created,
  });
}

/** PUT /api/offices — { order: ["DIST-A", ...] } rearranges the district offices (System Administrator). */
export async function PUT(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) return NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { order?: unknown };
  const order = Array.isArray(body.order) ? body.order.map(String) : null;
  if (!order?.length) return NextResponse.json({ ok: false, message: "No office order sent." }, { status: 400 });
  const r = await reorderOfficesByAdmin(user, order);
  if (!r.ok) return NextResponse.json(r, { status: r.status });
  return NextResponse.json({ ok: true, message: "Office order saved." });
}

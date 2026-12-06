import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../lib/server/legacy-store-guard";

import {
  appendAuditLog,
  getScopedOperationalSnapshot,
} from "@/lib/server/db";

export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, code: "UNAUTHENTICATED", message: "Sign-in required." },
      { status: 401 }
    );
  }

  if (user.mustChangePassword && !user.isImpersonating) {
    return NextResponse.json(
      {
        ok: false,
        code: "PASSWORD_CHANGE_REQUIRED",
        message:
          "You must change your temporary password before accessing GRIMS operational data.",
        user,
      },
      { status: 403 }
    );
  }

  const officeFilter = req.nextUrl.searchParams.get("officeId");

  try {
    const snapshot = getScopedOperationalSnapshot(user, officeFilter);
    return NextResponse.json({
      ok: true,
      user,
      snapshot,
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
      { ok: false, code: "FORBIDDEN_OFFICE", message: msg },
      { status: 403 }
    );
  }
}

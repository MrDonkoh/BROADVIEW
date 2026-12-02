import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { appendAuditLog } from "@/lib/server/db";
import { SESSION_COOKIE_NAME } from "@/lib/server/crypto-auth";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (user) {
    await appendAuditLog({
      userId: user.uid,
      staffId: user.employeeId,
      userName: user.fullName,
      userRole: user.role,
      officeId: user.officeId,
      officeName: user.officeName,
      action: "LOGOUT",
      recordReference: `users/${user.uid}`,
      summary: `Staff member ${user.fullName} (${user.employeeId}) signed out of GRIMS.`,
    });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

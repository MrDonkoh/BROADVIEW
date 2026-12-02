export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { ClamAvInstreamAdapter } from "@/lib/server/document-security/antivirus-adapter";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/security/scanner — reports whether the ClamAV daemon is reachable. */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }
  const enabled =
    process.env.GRIMS_CLAMAV_ENABLED === "true" ||
    Boolean(process.env.GRIMS_CLAMAV_HOST || process.env.GRIMS_CLAMAV_SOCKET);
  const version = enabled
    ? await new ClamAvInstreamAdapter().queryVersion(3000)
    : null;
  return NextResponse.json({
    ok: true,
    enabled,
    connected: Boolean(version),
    version,
  });
}

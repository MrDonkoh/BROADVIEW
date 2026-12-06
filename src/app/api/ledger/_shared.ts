import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";

export async function requireUser(req: NextRequest) {
  const user = await getServerSessionUser(req);
  if (!user) {
    return { user: null, res: NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 }) };
  }
  if (user.mustChangePassword && !user.isImpersonating) {
    return { user: null, res: NextResponse.json({ ok: false, message: "Change your temporary password first." }, { status: 403 }) };
  }
  return { user, res: null };
}

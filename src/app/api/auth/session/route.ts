import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";

export async function GET(req: NextRequest) {
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, authenticated: false, user: null },
      { status: 401 }
    );
  }
  return NextResponse.json({
    ok: true,
    authenticated: true,
    user,
  });
}

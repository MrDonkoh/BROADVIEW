export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { announcementAction, announcementReaders, commsOverview, commsUnread, conversationMessages, publishAnnouncement, sendMessage } from "@/lib/server/comms";
import { requireUser } from "../ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../lib/server/legacy-store-guard";

/**
 * GET /api/comms                 overview (announcements, conversations, staff, unread)
 * GET /api/comms?unread=1        unread counts only
 * GET /api/comms?conv=<id>       messages in a conversation (marks them read)
 * GET /api/comms?readers=<annId> who has / hasn't acknowledged an announcement
 */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const sp = req.nextUrl.searchParams;
  if (sp.get("unread")) return NextResponse.json({ ok: true, ...commsUnread(user) });
  if (sp.get("conv")) {
    const m = conversationMessages(user, sp.get("conv")!);
    return m ? NextResponse.json({ ok: true, messages: m }) : NextResponse.json({ ok: false, message: "Not found." }, { status: 404 });
  }
  if (sp.get("readers")) {
    const r = announcementReaders(user, sp.get("readers")!);
    return r ? NextResponse.json({ ok: true, ...r }) : NextResponse.json({ ok: false, message: "Not allowed." }, { status: 403 });
  }
  return NextResponse.json({ ok: true, ...commsOverview(user) }, { headers: { "Cache-Control": "private, no-store" } });
}

/** POST /api/comms { type: "message" | "announce" | "announcement-action", ... } */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({}));
  const r = b.type === "announce" ? await publishAnnouncement(user, b)
    : b.type === "announcement-action" ? await announcementAction(user, String(b.id || ""), ["ACK", "REMOVE", "PIN", "UNPIN"].includes(b.action) ? b.action : "ACK")
    : sendMessage(user, b);
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}

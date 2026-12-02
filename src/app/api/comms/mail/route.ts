export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { listMail, mailCounts, messageAction, readMessage, sendMail } from "@/lib/server/comms";
import { requireUser } from "@/app/api/ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/**
 * GET  /api/comms/mail?folder=inbox|sent|starred|trash&q=&count=1
 *       - returns the chosen folder's rows; with `count=1`, just the counts
 * GET  /api/comms/mail?msg=<id>                 one full message (marks it read)
 * POST /api/comms/mail                           send a mail or act on one
 *       { type: "send", toUid?, convId?, subject?, body, replyToId? }
 *       { type: "action", id, action: "STAR|UNSTAR|READ|UNREAD|TRASH|RESTORE|DELETE" }
 */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const sp = req.nextUrl.searchParams;
  if (sp.get("count")) return NextResponse.json({ ok: true, counts: mailCounts(user) });
  if (sp.get("msg")) {
    const m = readMessage(user, sp.get("msg")!);
    return m ? NextResponse.json({ ok: true, message: m }) : NextResponse.json({ ok: false, message: "Message not found." }, { status: 404 });
  }
  const folder = sp.get("folder") || "inbox";
  if (!["inbox", "sent", "starred", "trash"].includes(folder)) return NextResponse.json({ ok: false, message: "Unknown folder." }, { status: 400 });
  const rows = listMail(user, folder as "inbox" | "sent" | "starred" | "trash", { q: sp.get("q") || "" });
  return NextResponse.json({ ok: true, folder, rows, counts: mailCounts(user) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({})) as Record<string, string | undefined>;
  if (b.type === "action") {
    const act = ["STAR", "UNSTAR", "READ", "UNREAD", "TRASH", "RESTORE", "DELETE"].includes(String(b.action)) ? String(b.action) : "";
    if (!act) return NextResponse.json({ ok: false, message: "Unknown action." }, { status: 400 });
    const r = messageAction(user, String(b.id || ""), act as "STAR");
    return NextResponse.json(r, { status: r.ok ? 200 : r.status });
  }
  const r = sendMail(user, { toUid: b.toUid, convId: b.convId, subject: b.subject, body: b.body, replyToId: b.replyToId });
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}

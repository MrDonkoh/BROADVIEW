/**
 * Communication Centre: announcements (region-wide or to one office) and staff messaging
 * (direct messages and office channels). Stored in .data/grims-comms.json.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { SessionUser } from "@/types/database";
import { OFFICE_LABELS } from "@/lib/shared/ledger";
import { appendAuditLog, loadDatabaseState } from "./db";

const STORE = path.join(process.cwd(), ".data", "grims-comms.json");

export type Announcement = {
  id: string; title: string; body: string; audience: "ALL" | string; priority: "NORMAL" | "URGENT"; pinned: boolean;
  createdByUid: string; createdByName: string; createdByRole: string; createdAt: string; acks: Record<string, string>; removedAt?: string | null;
};
export type Conversation = { id: string; kind: "DIRECT" | "OFFICE" | "REGION"; members?: string[]; officeId?: string; title?: string; lastMessageAt: string };
export type Message = {
  id: string; convId: string; senderUid: string; senderName: string; body: string; createdAt: string;
  readBy: Record<string, string>;
  /** Optional subject line (Outlook-style). If absent, the UI uses the first line of the body. */
  subject?: string;
  /** Per-user star: uid → when it was starred. */
  starred?: Record<string, string>;
  /** Per-user trash: uid → when it was trashed. Permanent delete removes the message itself. */
  trashed?: Record<string, string>;
  /** Per-user explicit read/unread override (uid → when marked unread again). */
  unreadAgain?: Record<string, string>;
  /** The message this is a reply to, when applicable (for threading in Direct view). */
  replyToId?: string;
}
type Store = { announcements: Announcement[]; conversations: Conversation[]; messages: Message[] };

let cache: Store | null = null;
function load(): Store {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(STORE, "utf8")); } catch { cache = { announcements: [], conversations: [], messages: [] }; }
  return cache!;
}
function save(s: Store) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  cache = s;
  const tmp = `${STORE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, STORE);
}
const id = (p: string) => `${p}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;

const ANNOUNCERS = new Set(["SYSTEM_ADMIN", "REGIONAL_AUTHORIZER", "DISTRICT_ADMIN", "REGIONAL_MONITORING_OFFICER"]);
export const canAnnounce = (u: SessionUser) => u.status === "ACTIVE" && (ANNOUNCERS.has(u.role) || !!u.announceAccess);
const regional = (u: SessionUser) => u.role === "SYSTEM_ADMIN" || u.role === "REGIONAL_AUTHORIZER";
const seesAnnouncement = (u: SessionUser, a: Announcement) => !a.removedAt && (a.audience === "ALL" || a.audience === u.officeId || regional(u) || a.createdByUid === u.uid);

/** Slim, read-only announcement list to cache in the offline bundle (most recent first, pinned on top). */
export function offlineAnnouncements(user: SessionUser) {
  return load().announcements
    .filter((a) => seesAnnouncement(user, a))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 40)
    .map((a) => ({
      id: a.id, title: a.title, body: a.body, priority: a.priority, pinned: a.pinned,
      createdByName: a.createdByName, createdByRole: a.createdByRole, createdAt: a.createdAt,
      audienceLabel: a.audience === "ALL" ? "All offices" : OFFICE_LABELS[a.audience] || a.audience,
    }));
}

/** Office channel for every office + one region-wide channel, created on demand. */
function ensureChannels(s: Store) {
  const want: Conversation[] = [
    { id: "chan-REGION", kind: "REGION", title: "All staff", lastMessageAt: "" },
    ...Object.entries(OFFICE_LABELS).map(([oid, label]) => ({ id: `chan-${oid}`, kind: "OFFICE" as const, officeId: oid, title: label === "REGIONAL OFFICE" ? "Regional Office" : `${label.split(" ").map((w) => (w === "AMA" ? w : w[0] + w.slice(1).toLowerCase())).join(" ")} office`, lastMessageAt: "" })),
  ];
  let changed = false;
  for (const c of want) {
    const ex = s.conversations.find((x) => x.id === c.id);
    if (!ex) { s.conversations.push(c); changed = true; } else if (ex.title !== c.title) { ex.title = c.title; changed = true; }
  }
  return changed;
}
const inConv = (u: SessionUser, c: Conversation) =>
  c.kind === "REGION" || (c.kind === "OFFICE" && (c.officeId === u.officeId || regional(u))) || (c.kind === "DIRECT" && !!c.members?.includes(u.uid));

function staffDirectory() {
  return loadDatabaseState().users
    .filter((u) => u.status === "ACTIVE")
    .map((u) => ({ uid: u.uid, fullName: u.fullName, role: u.role, officeId: u.officeId, officeName: u.officeName, position: (u as unknown as { position?: string }).position || null }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export function commsOverview(user: SessionUser) {
  const s = load();
  if (ensureChannels(s)) save(s);
  const announcements = s.announcements
    .filter((a) => seesAnnouncement(user, a))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200)
    .map((a) => ({
      ...a, acks: undefined, acknowledged: !!a.acks[user.uid], ackCount: Object.keys(a.acks).length,
      audienceLabel: a.audience === "ALL" ? "All offices" : OFFICE_LABELS[a.audience] || a.audience,
      canRemove: a.createdByUid === user.uid || user.role === "SYSTEM_ADMIN",
    }));
  const dir = staffDirectory();
  const names = new Map(dir.map((d) => [d.uid, d.fullName]));
  const conversations = s.conversations
    .filter((c) => inConv(user, c))
    .map((c) => {
      const msgs = s.messages.filter((m) => m.convId === c.id);
      const last = msgs[msgs.length - 1];
      const other = c.kind === "DIRECT" ? c.members?.find((m) => m !== user.uid) : null;
      return {
        id: c.id, kind: c.kind, officeId: c.officeId || null,
        title: c.kind === "DIRECT" ? names.get(other || "") || "Former staff member" : c.title,
        lastMessage: last ? { body: last.body.slice(0, 120), senderName: last.senderName, createdAt: last.createdAt } : null,
        unread: msgs.filter((m) => m.senderUid !== user.uid && !m.readBy[user.uid]).length,
        lastMessageAt: c.lastMessageAt,
      };
    })
    .sort((a, b) => (b.lastMessageAt || "").localeCompare(a.lastMessageAt || "") || a.title!.localeCompare(b.title!));
  const unreadAnnouncements = announcements.filter((a) => !a.acknowledged && a.createdByUid !== user.uid).length;
  return {
    me: { uid: user.uid, canAnnounce: canAnnounce(user), regional: regional(user), officeId: user.officeId },
    offices: Object.entries(OFFICE_LABELS).map(([oid, label]) => ({ id: oid, label })),
    announcements, conversations, staff: dir.filter((d) => d.uid !== user.uid),
    unread: { messages: conversations.reduce((a, c) => a + c.unread, 0), announcements: unreadAnnouncements },
  };
}

export function commsUnread(user: SessionUser) {
  const o = commsOverview(user);
  return o.unread;
}

export function conversationMessages(user: SessionUser, convId: string) {
  const s = load();
  const c = s.conversations.find((x) => x.id === convId);
  if (!c || !inConv(user, c)) return null;
  const msgs = s.messages.filter((m) => m.convId === convId).slice(-300);
  let changed = false;
  for (const m of msgs) if (m.senderUid !== user.uid && !m.readBy[user.uid]) { m.readBy[user.uid] = new Date().toISOString(); changed = true; }
  if (changed) save(s);
  return msgs.map((m) => ({ id: m.id, senderUid: m.senderUid, senderName: m.senderName, body: m.body, createdAt: m.createdAt, readCount: Object.keys(m.readBy).length }));
}

export function sendMessage(user: SessionUser, b: { convId?: string; toUid?: string; body?: string }) {
  const body = String(b.body || "").trim().slice(0, 4000);
  if (!body) return { ok: false as const, status: 400, message: "Type a message." };
  const s = load();
  ensureChannels(s);
  let conv: Conversation | undefined;
  if (b.toUid) {
    const other = staffDirectory().find((d) => d.uid === b.toUid);
    if (!other || other.uid === user.uid) return { ok: false as const, status: 404, message: "Staff member not found." };
    const members = [user.uid, other.uid].sort();
    conv = s.conversations.find((c) => c.kind === "DIRECT" && c.members?.join("|") === members.join("|"));
    if (!conv) { conv = { id: id("dm"), kind: "DIRECT", members, lastMessageAt: "" }; s.conversations.push(conv); }
  } else conv = s.conversations.find((c) => c.id === b.convId);
  if (!conv || !inConv(user, conv)) return { ok: false as const, status: 404, message: "Conversation not found." };
  const now = new Date().toISOString();
  s.messages.push({ id: id("msg"), convId: conv.id, senderUid: user.uid, senderName: user.fullName, body, createdAt: now, readBy: { [user.uid]: now } });
  conv.lastMessageAt = now;
  save(s);
  return { ok: true as const, convId: conv.id };
}

export async function publishAnnouncement(user: SessionUser, b: { title?: string; body?: string; audience?: string; priority?: string; pinned?: boolean }) {
  if (!canAnnounce(user)) return { ok: false as const, status: 403, message: "Your role cannot publish announcements." };
  const title = String(b.title || "").trim().slice(0, 140), body = String(b.body || "").trim().slice(0, 6000);
  if (!title || !body) return { ok: false as const, status: 400, message: "Add a title and a message." };
  let audience = b.audience && (b.audience === "ALL" || OFFICE_LABELS[b.audience]) ? b.audience : "ALL";
  if (!regional(user)) audience = user.officeId; // district admins post to their own office
  const s = load();
  const a: Announcement = {
    id: id("ann"), title, body, audience, priority: b.priority === "URGENT" ? "URGENT" : "NORMAL", pinned: !!b.pinned && regional(user),
    createdByUid: user.uid, createdByName: user.fullName, createdByRole: user.role, createdAt: new Date().toISOString(), acks: {},
  };
  s.announcements.push(a);
  save(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role, officeId: user.officeId, officeName: user.officeName,
    action: "ANNOUNCEMENT_PUBLISHED", recordReference: `comms/${a.id}`,
    summary: `${user.fullName} published ${a.priority === "URGENT" ? "an URGENT" : "an"} announcement to ${audience === "ALL" ? "all offices" : OFFICE_LABELS[audience]}: "${title}".`,
  });
  return { ok: true as const };
}

export async function announcementAction(user: SessionUser, annId: string, action: "ACK" | "REMOVE" | "PIN" | "UNPIN") {
  const s = load();
  const a = s.announcements.find((x) => x.id === annId);
  if (!a || !seesAnnouncement(user, a)) return { ok: false as const, status: 404, message: "Announcement not found." };
  if (action === "ACK") a.acks[user.uid] = new Date().toISOString();
  else if (action === "REMOVE") {
    if (a.createdByUid !== user.uid && user.role !== "SYSTEM_ADMIN") return { ok: false as const, status: 403, message: "Only the author or a System Administrator can remove this." };
    a.removedAt = new Date().toISOString();
    await appendAuditLog({
      userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role, officeId: user.officeId, officeName: user.officeName,
      action: "ANNOUNCEMENT_REMOVED", recordReference: `comms/${a.id}`, summary: `${user.fullName} removed the announcement "${a.title}".`,
    });
  } else {
    if (!regional(user)) return { ok: false as const, status: 403, message: "Not allowed." };
    a.pinned = action === "PIN";
  }
  save(s);
  return { ok: true as const };
}

export function announcementReaders(user: SessionUser, annId: string) {
  const a = load().announcements.find((x) => x.id === annId);
  if (!a || (a.createdByUid !== user.uid && !regional(user))) return null;
  const dir = staffDirectory();
  const audience = dir.filter((d) => a.audience === "ALL" || d.officeId === a.audience);
  return {
    acknowledged: audience.filter((d) => a.acks[d.uid]).map((d) => ({ name: d.fullName, office: d.officeName, at: a.acks[d.uid] })),
    pending: audience.filter((d) => !a.acks[d.uid] && d.uid !== a.createdByUid).map((d) => ({ name: d.fullName, office: d.officeName })),
  };
}


/* ------------------------------ Outlook-style inbox / sent / starred / trash ------------------------------ */

type MailRow = {
  id: string; convId: string; convKind: Conversation["kind"]; convTitle: string;
  senderUid: string; senderName: string;
  toLabel: string;
  subject: string; preview: string;
  createdAt: string;
  unread: boolean; starred: boolean; mine: boolean;
};

const subjectOf = (m: Message) => (m.subject && m.subject.trim()) || (m.body.split(/\r?\n/)[0] || "").slice(0, 120) || "(no subject)";
const previewOf = (m: Message) => m.body.replace(/\s+/g, " ").trim().slice(0, 180);
const isTrashed = (m: Message, uid: string) => !!(m.trashed && m.trashed[uid]);
const isStarred = (m: Message, uid: string) => !!(m.starred && m.starred[uid]);
const isRead = (m: Message, uid: string) => !!m.readBy[uid] && !(m.unreadAgain && m.unreadAgain[uid] && m.unreadAgain[uid] > m.readBy[uid]);

function convTitleFor(user: SessionUser, c: Conversation, names: Map<string, string>) {
  if (c.kind === "DIRECT") {
    const other = c.members?.find((m) => m !== user.uid);
    return names.get(other || "") || "Former staff member";
  }
  return c.title || "";
}

function rowOf(user: SessionUser, m: Message, c: Conversation, names: Map<string, string>): MailRow {
  const mine = m.senderUid === user.uid;
  return {
    id: m.id, convId: c.id, convKind: c.kind,
    convTitle: convTitleFor(user, c, names),
    senderUid: m.senderUid, senderName: m.senderName,
    toLabel: c.kind === "DIRECT" ? (mine ? (names.get(c.members?.find((x) => x !== user.uid) || "") || "Former staff member") : "You") : (c.title || ""),
    subject: subjectOf(m),
    preview: previewOf(m),
    createdAt: m.createdAt,
    unread: !mine && !isRead(m, user.uid),
    starred: isStarred(m, user.uid), mine,
  };
}

/** List messages for an Outlook-style folder: inbox, sent, starred, trash, or all. Includes channels. */
export function listMail(user: SessionUser, folder: "inbox" | "sent" | "starred" | "trash", opts: { q?: string } = {}) {
  const s = load();
  if (ensureChannels(s)) save(s);
  const names = new Map(staffDirectory().map((d) => [d.uid, d.fullName]));
  const convs = new Map(s.conversations.filter((c) => inConv(user, c)).map((c) => [c.id, c]));
  const q = (opts.q || "").trim().toLowerCase();
  const rows: MailRow[] = [];
  for (const m of s.messages) {
    const c = convs.get(m.convId);
    if (!c) continue;
    const trashed = isTrashed(m, user.uid);
    if (folder === "trash") { if (!trashed) continue; }
    else if (trashed) continue;
    const mine = m.senderUid === user.uid;
    if (folder === "inbox" && mine) continue;
    if (folder === "sent" && !mine) continue;
    if (folder === "starred" && !isStarred(m, user.uid)) continue;
    const r = rowOf(user, m, c, names);
    if (q && !`${r.subject} ${r.preview} ${r.senderName} ${r.convTitle}`.toLowerCase().includes(q)) continue;
    rows.push(r);
  }
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return rows.slice(0, 500);
}

/** Folder counts (Inbox, Sent, Starred, Trash) with unread totals where relevant. */
export function mailCounts(user: SessionUser) {
  const s = load();
  ensureChannels(s);
  const convs = new Map(s.conversations.filter((c) => inConv(user, c)).map((c) => [c.id, c]));
  const c = { inbox: 0, inboxUnread: 0, sent: 0, starred: 0, trash: 0 };
  for (const m of s.messages) {
    if (!convs.has(m.convId)) continue;
    const trashed = isTrashed(m, user.uid);
    const mine = m.senderUid === user.uid;
    if (trashed) { c.trash++; continue; }
    if (mine) c.sent++;
    else { c.inbox++; if (!isRead(m, user.uid)) c.inboxUnread++; }
    if (isStarred(m, user.uid)) c.starred++;
  }
  return c;
}

/** Full message (with recipients and thread context). Marks the message read when opened. */
export function readMessage(user: SessionUser, msgId: string) {
  const s = load();
  const m = s.messages.find((x) => x.id === msgId);
  if (!m) return null;
  const c = s.conversations.find((x) => x.id === m.convId);
  if (!c || !inConv(user, c)) return null;
  const names = new Map(staffDirectory().map((d) => [d.uid, d.fullName]));
  const other = c.kind === "DIRECT" ? c.members?.find((u) => u !== user.uid) : null;
  // Thread: previous reply chain (newest-first), capped.
  const thread = c.kind === "DIRECT"
    ? s.messages.filter((x) => x.convId === c.id && x.id !== m.id && !isTrashed(x, user.uid)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    : [];
  if (m.senderUid !== user.uid) {
    const now = new Date().toISOString();
    if (!m.readBy[user.uid] || (m.unreadAgain && m.unreadAgain[user.uid])) {
      m.readBy[user.uid] = now;
      if (m.unreadAgain) delete m.unreadAgain[user.uid];
      save(s);
    }
  }
  return {
    id: m.id, convId: c.id, convKind: c.kind, convTitle: convTitleFor(user, c, names),
    toLabel: c.kind === "DIRECT" ? (m.senderUid === user.uid ? names.get(other || "") || "Former staff member" : "You") : (c.title || ""),
    recipientUid: c.kind === "DIRECT" ? other || null : null,
    senderUid: m.senderUid, senderName: m.senderName,
    subject: subjectOf(m), body: m.body, createdAt: m.createdAt,
    mine: m.senderUid === user.uid,
    starred: isStarred(m, user.uid),
    thread: thread.slice(-20).map((x) => ({ id: x.id, senderUid: x.senderUid, senderName: x.senderName, subject: subjectOf(x), preview: previewOf(x), createdAt: x.createdAt })),
  };
}

/** Star / unstar / read / unread / trash / restore / delete a message for this user. */
export function messageAction(user: SessionUser, msgId: string, action: "STAR" | "UNSTAR" | "READ" | "UNREAD" | "TRASH" | "RESTORE" | "DELETE") {
  const s = load();
  const m = s.messages.find((x) => x.id === msgId);
  if (!m) return { ok: false as const, status: 404, message: "Message not found." };
  const c = s.conversations.find((x) => x.id === m.convId);
  if (!c || !inConv(user, c)) return { ok: false as const, status: 404, message: "Message not found." };
  const now = new Date().toISOString();
  if (action === "STAR") { m.starred = { ...(m.starred || {}), [user.uid]: now }; }
  else if (action === "UNSTAR") { if (m.starred) delete m.starred[user.uid]; }
  else if (action === "READ") { m.readBy[user.uid] = now; if (m.unreadAgain) delete m.unreadAgain[user.uid]; }
  else if (action === "UNREAD") { if (m.senderUid === user.uid) return { ok: false as const, status: 400, message: "Can't mark your own message unread." }; m.unreadAgain = { ...(m.unreadAgain || {}), [user.uid]: now }; }
  else if (action === "TRASH") { m.trashed = { ...(m.trashed || {}), [user.uid]: now }; }
  else if (action === "RESTORE") { if (m.trashed) delete m.trashed[user.uid]; }
  else if (action === "DELETE") {
    // Permanent delete: only the sender can hard-delete, and only from their Trash.
    if (m.senderUid !== user.uid) { if (m.trashed) delete m.trashed[user.uid]; save(s); return { ok: true as const }; }
    s.messages = s.messages.filter((x) => x.id !== m.id);
  }
  save(s);
  return { ok: true as const };
}

/** Send a mail-style message with optional subject. toUid is for a direct message; convId for a channel. */
export function sendMail(user: SessionUser, b: { toUid?: string; convId?: string; subject?: string; body?: string; replyToId?: string }) {
  const body = String(b.body || "").trim().slice(0, 8000);
  if (!body) return { ok: false as const, status: 400, message: "Type a message." };
  const subject = String(b.subject || "").trim().slice(0, 140);
  const s = load();
  ensureChannels(s);
  let conv: Conversation | undefined;
  if (b.toUid) {
    const other = staffDirectory().find((d) => d.uid === b.toUid);
    if (!other || other.uid === user.uid) return { ok: false as const, status: 404, message: "Staff member not found." };
    const members = [user.uid, other.uid].sort();
    conv = s.conversations.find((c) => c.kind === "DIRECT" && c.members?.join("|") === members.join("|"));
    if (!conv) { conv = { id: id("dm"), kind: "DIRECT", members, lastMessageAt: "" }; s.conversations.push(conv); }
  } else conv = s.conversations.find((c) => c.id === b.convId);
  if (!conv || !inConv(user, conv)) return { ok: false as const, status: 404, message: "Conversation not found." };
  const now = new Date().toISOString();
  const msg: Message = {
    id: id("msg"), convId: conv.id, senderUid: user.uid, senderName: user.fullName, body, createdAt: now, readBy: { [user.uid]: now },
    ...(subject ? { subject } : {}),
    ...(b.replyToId ? { replyToId: String(b.replyToId) } : {}),
  };
  s.messages.push(msg);
  conv.lastMessageAt = now;
  save(s);
  return { ok: true as const, msgId: msg.id, convId: conv.id };
}

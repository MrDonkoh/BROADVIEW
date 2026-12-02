/**
 * What the in-app assistant may explain to each person. The guide is split into sections, each tied
 * to a permission the person's role actually holds. Only the sections they hold are put in the
 * assistant's instructions — so it cannot walk anyone through something outside their powers, because
 * it has never been given those steps. Data answers are separately scoped by the data tools.
 */
import type { SessionUser } from "@/types/database";
import { ROLE_DEFINITIONS, canViewStaffKpis, canEditStaffKpis } from "@/lib/server/rbac";
import { canRecordPayments } from "./ledger-store";
import { canAnnounce } from "./comms";
import { LOG_CLEAR_USERNAME } from "./db";

type Section = { id: string; title: string; allowed: (u: SessionUser) => boolean; text: string };
const perm = (u: SessionUser) => ROLE_DEFINITIONS[u.role]?.permissions;

const SECTIONS: Section[] = [
  {
    id: "basics", title: "Getting around BROADVIEW", allowed: () => true,
    text: `BROADVIEW is your organisation's lending management workspace. Sign in with your corporate username; a temporary password must be changed at first login. The left menu lists the modules you can open; "Home" is the dashboard. The Full screen button hides the browser tabs. Your role decides which modules and actions you see — if something isn't in your menu, your role doesn't include it.`,
  },
  {
    id: "ledger-read", title: "Viewing loans, repayments and arrears", allowed: () => true,
    text: `Loan Management shows the repayment ledger as a spreadsheet (read-only table on phones). Each loan shows amount, total repayable, paid, outstanding, arrears and status (ACTIVE, IN ARREARS, CLOSED). Arrears = the part of what has fallen due on the schedule that is unpaid; loans with no schedule that still owe are treated as fully overdue. Portfolio at risk (PAR) = outstanding on loans in arrears ÷ gross outstanding, capped at 100%. Reports & Analytics shows portfolio totals, arrears ageing, by office/product/officer, and monthly collections. You only see the offices your role covers.`,
  },
  {
    id: "offline", title: "Field work and the offline desk", allowed: (u) => canRecordPayments(u),
    text: `Field staff can work offline: the Offline Desk (installable app) stores loans and receipts on the phone, issues offline receipt numbers, captures GPS and the client's signature, and syncs when the signal returns. Field-verified visits (GPS-stamped or marked field visit) count toward the monthly visit target.`,
  },
  {
    id: "payments", title: "Recording repayments and receipts", allowed: (u) => canRecordPayments(u),
    text: `Record a repayment from Loan Management or Collections & Receipts: pick the loan, enter amount and date, and BROADVIEW issues a receipt number (office-specific, prefix-year-sequence). Physical receipts can be captured in Physical Receipts. Payments that can't be matched to a loan go to the Unidentified Payments list for sorting.`,
  },
  {
    id: "upload", title: "Uploading documents", allowed: (u) => !!perm(u)?.canUploadDocuments,
    text: `Document Vault: choose the office, category and file, then upload. Files are scanned and validated; uploads then wait for regional authorization. Only certain formats and sizes are accepted.`,
  },
  {
    id: "authorize", title: "Authorizing documents", allowed: (u) => !!perm(u)?.canAuthorizeDocuments,
    text: `Authorization Centre: open a pending document, review it, then approve, reject, or request corrections. Approval is recorded with your name in the audit trail. Authorizers may edit protected documents and soft-delete documents across all offices.`,
  },
  {
    id: "audit-view", title: "Reading audit logs", allowed: (u) => !!perm(u)?.canViewAuditLogs,
    text: `Audit Logs lists append-only events (sign-ins, uploads, approvals, exports, blocked attempts) you are permitted to see, with filters. Entries cannot be edited.`,
  },
  {
    id: "audit-clear", title: "Clearing audit logs", allowed: (u) => u.status === "ACTIVE" && u.role === "SYSTEM_ADMIN" && u.username === LOG_CLEAR_USERNAME,
    text: `Only the designated log custodian can clear audit logs, from the Audit Logs module (a confirmation is required, and the clearing itself is logged).`,
  },
  {
    id: "staff-admin", title: "Managing staff accounts", allowed: (u) => !!perm(u)?.canManageStaff,
    text: `Staff Management: Create Staff Account issues a temporary password; each row can be edited (office, role, position), suspended, have its password reset, or deleted (deletion asks for confirmation and shows what the person has been involved in). Offices are managed in Office Management.`,
  },
  {
    id: "roles-admin", title: "Custom roles", allowed: (u) => u.status === "ACTIVE" && u.role === "SYSTEM_ADMIN" && u.username === LOG_CLEAR_USERNAME,
    text: `Staff Management → Manage Roles lets the system owner create custom roles (an access level, the modules shown, optional Staff KPI access and announcement posting), rename built-in roles, and delete unused custom roles.`,
  },
  {
    id: "kpi-view", title: "Staff KPI scorecard", allowed: (u) => canViewStaffKpis(u),
    text: `Staff KPIs scores each officer (by the loan's "Assigned To") on eight weighted measures: portfolio managed 5, repayments this month 25, recovery rate 20, PAR 15, loans fully repaid 10, receipts issued 10, client visits 10, record keeping 5 (weights can be retuned). A * on a score means some weight isn't assessed yet. Use the month selector, dashboard, and Excel/PDF export. Monitoring notes can be added; "Review & freeze month" locks that month's figures.`,
  },
  {
    id: "kpi-edit", title: "Editing KPI targets and weights", allowed: (u) => canEditStaffKpis(u),
    text: `Click the pencils on Staff KPIs to change an officer's monthly repayment target (default comes from their schedules) or record-keeping %, and each measure's weight/target and the monthly visit target. Frozen months can't be edited; a System Administrator can reopen one.`,
  },
  {
    id: "announce", title: "Announcements and messaging", allowed: (u) => canAnnounce(u),
    text: `Communication Centre: post an announcement to selected offices or everyone; it also appears as a notice on the Offline Desk.`,
  },
  {
    id: "comms-read", title: "Communication Centre", allowed: () => true,
    text: `Communication Centre shows announcements and messages sent to you; unread items show a badge.`,
  },
  {
    id: "settings", title: "System settings", allowed: (u) => !!perm(u)?.canManageSystemSettings,
    text: `System Settings holds administrator configuration, such as retention policies and security options.`,
  },
];

export function permittedGuide(user: SessionUser) {
  const on = SECTIONS.filter((s) => s.allowed(user));
  const off = SECTIONS.filter((s) => !s.allowed(user) && !["basics", "comms-read"].includes(s.id));
  return {
    guide: on.map((s) => `### ${s.title}\n${s.text}`).join("\n\n"),
    // Only the NAMES of withheld areas, so the assistant recognises and declines them. No steps are included.
    withheld: off.map((s) => s.title),
    allowedTitles: on.map((s) => s.title),
  };
}

/** Conversation starters that fit this person's role. */
export function suggestionsFor(user: SessionUser): string[] {
  const out = ["What can I do in BROADVIEW with my role?", "Show me my portfolio at a glance"];
  if (canRecordPayments(user)) out.push("How do I record a repayment?");
  if (perm(user)?.canAuthorizeDocuments) out.push("How do I approve a pending document?");
  if (canViewStaffKpis(user)) out.push("Who are the top performers this month?");
  out.push("Which loans are most in arrears?");
  out.push("What's today's USD to GHS exchange rate?");
  return out.slice(0, 6);
}

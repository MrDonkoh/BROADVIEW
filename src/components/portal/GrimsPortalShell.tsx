"use client";
import { OfflineSyncAgent } from "@/components/offline/OfflineSyncAgent";
import { forgetClientData } from "@/lib/client/offline-store";
import { BRAND } from "@/lib/shared/platform-logo";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Building2,
  UserCog,
  Users,
  FolderLock,
  Briefcase,
  CalendarClock,
  Receipt,
  MapPin,
  MessageSquare,
  BarChart3,
  ShieldCheck,
  ScrollText,
  Settings,
  LogOut,
  Menu,
  X,
  Lock,
  RefreshCw,
  CloudOff,
  FileSpreadsheet,
  Target,
  Maximize2,
  Minimize2,
  Mail,
  ChevronDown,
  Globe,
  Info,
  Image as ImageIcon,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import {
  AnnouncementRecord,
  AuditLogRecord,
  AuthorizationRecord,
  ClientRecord,
  CollectionRecord,
  DocumentRecord,
  FieldVisitRecord,
  LoanRecord,
  NotificationRecord,
  OfficeRecord,
  RepaymentScheduleRecord,
  RoleDefinitionRecord,
  SessionUser,
  SystemSettingsRecord,
  UserRecord,
} from "@/types/database";
import { TopicArt, type TopicKey } from "@/components/ui/TopicArt";
import { PwaRegistration } from "@/components/pwa/PwaRegistration";
import { DashboardOverview } from "./DashboardOverview";
import { OfficeManagementView } from "./OfficeManagementView";
import { StaffManagementView } from "./StaffManagementView";
import { DocumentVaultAndAuthView } from "./DocumentVaultAndAuthView";
import { AuditLogsView } from "./AuditLogsView";
import { FutureModulesAndSettingsView } from "./FutureModulesAndSettingsView";
import { FieldOperationsView } from "./FieldOperationsView";
import { LedgerRegisterView } from "./LedgerRegisterView";
import { ReportsAnalyticsView } from "./ReportsAnalyticsView";
import { AssistantChat } from "./AssistantChat";
import { StaffKpiView } from "./StaffKpiView";
import { OfflineActivityView } from "./OfflineActivityView";
import { PhysicalReceiptsView } from "./PhysicalReceiptsView";
import { CommunicationCentreView } from "./CommunicationCentreView";
import { MailInboxView } from "./MailInboxView";
import dynamic from "next/dynamic";
const LoanManagementView = dynamic(() => import("./LoanManagementView").then((m) => m.LoanManagementView), { ssr: false });

interface NavItem {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  stageOneActive?: boolean;
}

const NAVIGATION_ITEMS: NavItem[] = [
  { key: "DASHBOARD", label: "Dashboard", icon: LayoutDashboard, stageOneActive: true },
  { key: "OFFICE_MANAGEMENT", label: "Office Management", icon: Building2, stageOneActive: true },
  { key: "STAFF_MANAGEMENT", label: "Staff Management", icon: UserCog, stageOneActive: true },
  { key: "CLIENT_REGISTER", label: "Client Register", icon: Users, stageOneActive: true },
  { key: "DOCUMENT_VAULT", label: "Document Vault", icon: FolderLock, stageOneActive: true },
  { key: "LOAN_MANAGEMENT", label: "Loan Management", icon: Briefcase, stageOneActive: true },
  { key: "REPAYMENT_TRACKING", label: "Repayment Tracking", icon: CalendarClock, stageOneActive: true },
  { key: "COLLECTIONS_RECEIPTS", label: "Repayments and Receipts", icon: Receipt, stageOneActive: true },
  { key: "PHYSICAL_RECEIPTS", label: "Physical Receipts", icon: FileSpreadsheet, stageOneActive: true },
  { key: "FIELD_OPERATIONS", label: "Field Operations", icon: MapPin, stageOneActive: true },
  { key: "MAIL_INBOX", label: "Inbox", icon: Mail, stageOneActive: true },
  { key: "COMMUNICATION_CENTRE", label: "Communication Centre", icon: MessageSquare, stageOneActive: true },
  { key: "REPORTS_ANALYTICS", label: "Reports and Analytics", icon: BarChart3, stageOneActive: true },
  { key: "STAFF_KPI", label: "Staff KPIs", icon: Target, stageOneActive: true },
  { key: "AUTHORIZATION_CENTRE", label: "Authorization Centre", icon: ShieldCheck, stageOneActive: true },
  { key: "AUDIT_LOGS", label: "Audit Logs", icon: ScrollText, stageOneActive: true },
  { key: "OFFLINE_ACTIVITY", label: "Offline Activity", icon: CloudOff, stageOneActive: true },
  { key: "SYSTEM_SETTINGS", label: "System Settings", icon: Settings, stageOneActive: true },
];

const KPI_ROLES = ["SYSTEM_ADMIN", "REGIONAL_AUTHORIZER", "DISTRICT_ADMIN", "REGIONAL_MONITORING_OFFICER"];
const MONITOR_MODULES = ["DASHBOARD", "STAFF_KPI", "REPORTS_ANALYTICS", "COMMUNICATION_CENTRE", "MAIL_INBOX"];
const canSeeModule = (key: string, u: { role: string; allowedModules?: string[] | null }) => {
  if (u.allowedModules) return u.allowedModules.includes(key);
  const role = u.role;
  return role === "REGIONAL_MONITORING_OFFICER" ? MONITOR_MODULES.includes(key)
    : key === "OFFLINE_ACTIVITY" ? role === "SYSTEM_ADMIN" : key === "STAFF_KPI" ? KPI_ROLES.includes(role) : true;
};


interface NavGroup {
  key: string;
  label: string;
  blurb: string;
  image: string;
  items: { key: string; blurb: string }[];
}

/** Generic placeholder tile (no real photo shipped) — a tenant's own gallery photos can replace these later. */
const placeholderTile = (hex: string) =>
  "data:image/svg+xml;utf8," +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="${hex}"/></svg>`);

/** Top-nav structure: each group opens a Nike-style mega menu with a photo tile. */
const NAV_GROUPS: NavGroup[] = [
  { key: "g-clients", label: "Clients & Loans", blurb: "Register clients, book loans and follow every cedi from disbursement to final instalment.", image: placeholderTile("#0B1626"),
    items: [
      { key: "CLIENT_REGISTER", blurb: "Every borrower, one register" },
      { key: "LOAN_MANAGEMENT", blurb: "Applications, approvals, schedules" },
      { key: "REPAYMENT_TRACKING", blurb: "24-instalment tracking & arrears" },
      { key: "COLLECTIONS_RECEIPTS", blurb: "Record repayments, issue receipts" },
      { key: "PHYSICAL_RECEIPTS", blurb: "Match paper receipts to the ledger" },
      { key: "FIELD_OPERATIONS", blurb: "Field visits and client mapping" },
    ] },
  { key: "g-people", label: "Offices & People", blurb: "Branches, officers and performance across your organisation.", image: placeholderTile("#1f6f54"),
    items: [
      { key: "OFFICE_MANAGEMENT", blurb: "Branch offices & codes" },
      { key: "STAFF_MANAGEMENT", blurb: "Accounts, roles and access" },
      { key: "STAFF_KPI", blurb: "Scorecards and monthly reviews" },
    ] },
  { key: "g-docs", label: "Documents", blurb: "Secure vault with a signed approval trail for every file.", image: placeholderTile("#3a3a3a"),
    items: [
      { key: "DOCUMENT_VAULT", blurb: "Upload, search and protect files" },
      { key: "AUTHORIZATION_CENTRE", blurb: "Regional Authorizer approvals" },
    ] },
  { key: "g-talk", label: "Communication", blurb: "Mail, messages and announcements in one place.", image: placeholderTile("#8a5a1f"),
    items: [
      { key: "MAIL_INBOX", blurb: "Your inbox" },
      { key: "COMMUNICATION_CENTRE", blurb: "Announcements and staff messages" },
    ] },
  { key: "g-insight", label: "Insights", blurb: "Reports, analytics and a tamper-evident audit trail.", image: placeholderTile("#2a2a5c"),
    items: [
      { key: "REPORTS_ANALYTICS", blurb: "Portfolio and recovery reports" },
      { key: "AUDIT_LOGS", blurb: "Who did what, and when" },
    ] },
  { key: "g-admin", label: "Admin", blurb: "System settings, offline sync and the public gallery.", image: placeholderTile("#555555"),
    items: [
      { key: "SYSTEM_SETTINGS", blurb: "Roles, policies and configuration" },
      { key: "OFFLINE_ACTIVITY", blurb: "Offline sync activity" },
    ] },
];

type Toast = { id: number; title: string; body?: string };

function ToastStack({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed right-4 top-20 z-[70] flex w-[min(92vw,340px)] flex-col gap-2 print:hidden">
      {toasts.map((t) => (
        <div key={t.id} className="grims-toast pointer-events-auto flex items-start gap-3 rounded-2xl border border-white/70 bg-white/90 p-3.5 shadow-[0_18px_50px_-18px_rgba(40,30,10,0.35)] backdrop-blur-xl">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--grims-navy)] text-white"><Sparkles className="h-3.5 w-3.5" /></span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-bold text-[var(--grims-ink)]">{t.title}</div>
            {t.body && <div className="mt-0.5 text-[12px] leading-snug text-[var(--grims-ink-secondary)]">{t.body}</div>}
          </div>
          <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="rounded-full p-1 text-[var(--grims-ink-tertiary)] hover:bg-black/5"><X className="h-3.5 w-3.5" /></button>
        </div>
      ))}
    </div>
  );
}

/** Welcome pop-up shown once per browser session after sign-in. */
function WelcomeModal({ name, role, office, onClose, onGo }: { name: string; role: string; office: string; onClose: () => void; onGo: (m: string) => void }) {
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(20,16,8,0.45)] p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="grims-pop relative w-full max-w-[880px] overflow-hidden rounded-[28px] bg-[#F7F4EC] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.5)] md:grid md:grid-cols-[1fr_1.05fr]" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-4 z-10 rounded-full bg-white/90 p-2 shadow hover:bg-white"><X className="h-4 w-4" /></button>
        <div className="relative hidden min-h-[420px] md:block">
          <TopicArt topic="welcome" className="absolute inset-0 h-full w-full" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
          <div className="absolute bottom-5 left-5 right-5 text-white">
            <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#F1D58E]">BROADVIEW</div>
            <div className="mt-1 text-lg font-extrabold leading-tight">Growing small and micro businesses across Ghana.</div>
          </div>
        </div>
        <div className="p-7 sm:p-9">
          <div className="grims-eyebrow">Welcome back</div>
          <h2 className="mt-3 text-[34px] font-black leading-[1.02] tracking-[-0.035em] text-[var(--grims-ink)]">{greet},<br />{name}.</h2>
          <p className="mt-3 text-[14px] leading-relaxed text-[var(--grims-ink-secondary)]">You are signed in as <b className="text-[var(--grims-ink)]">{role}</b> at <b className="text-[var(--grims-ink)]">{office}</b>. Everything you do in BROADVIEW is recorded in the audit trail.</p>
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            {[
              ["DASHBOARD", "Open dashboard", LayoutDashboard],
              ["COLLECTIONS_RECEIPTS", "Record a repayment", Receipt],
              ["CLIENT_REGISTER", "Find a client", Users],
              ["MAIL_INBOX", "Check inbox", Mail],
            ].map(([k, l, I]) => {
              const Icon = I as React.ComponentType<{ className?: string }>;
              return (
                <button key={k as string} type="button" onClick={() => onGo(k as string)}
                  className="group flex items-center gap-2.5 rounded-2xl border border-black/10 bg-white/80 px-3.5 py-3 text-left text-[13px] font-bold transition hover:-translate-y-0.5 hover:bg-white hover:shadow-md">
                  <Icon className="h-4 w-4 text-[var(--grims-gold)]" />{l as string}
                </button>
              );
            })}
          </div>
          <button type="button" onClick={onClose} className="grims-btn-primary mt-6 w-full !py-3">Let&apos;s go <ArrowRight className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );
}

function AppFullscreenButton() {
  const [fs, setFs] = useState(false);
  useEffect(() => {
    const on = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };
  return (
    <button type="button" onClick={toggle} title={fs ? "Exit full screen (Esc)" : "Full screen"}
      className="inline-flex items-center justify-center h-9 w-9 rounded-full text-[var(--grims-ink-secondary)] hover:bg-black/5 hover:text-[var(--grims-ink)] transition cursor-pointer">
      {fs ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
    </button>
  );
}

const initials = (name: string) =>
  (name || "").replace(/^(mr|mrs|ms|miss|dr)\.?\s+/i, "").split(" ").filter(Boolean).slice(0, 2).map((x: string) => x[0]).join("").toUpperCase();

interface OperationalSnapshot {
  scopeMode: "REGIONAL_WIDE" | "DISTRICT_ISOLATED";
  effectiveOfficeFilter: string;
  metrics: {
    totalRegisteredClients: number;
    numberOfDistrictOffices: number;
    totalRegisteredStaff: number;
    totalUploadedDocuments: number;
    pendingDocumentAuthorizations: number;
    approvedDocuments: number;
    activeLoansCount: number;
    outstandingLoanPortfolioGhs: number;
    collectionsRecordedGhs: number;
    collectionsCount: number;
  };
  offices: OfficeRecord[];
  regionalAuthorizers: UserRecord[];
  users: UserRecord[];
  roles: RoleDefinitionRecord[];
  clients: ClientRecord[];
  loans: LoanRecord[];
  documents: DocumentRecord[];
  authorizations: AuthorizationRecord[];
  repaymentSchedules: RepaymentScheduleRecord[];
  collections: CollectionRecord[];
  fieldVisits: FieldVisitRecord[];
  announcements: AnnouncementRecord[];
  notifications: NotificationRecord[];
  auditLogs: AuditLogRecord[];
  systemSettings: SystemSettingsRecord;
}

export function GrimsPortalShell({
  initialUser,
  initialSnapshot,
}: {
  initialUser: SessionUser;
  initialSnapshot: OperationalSnapshot;
}) {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser>(initialUser);
  const [snapshot, setSnapshot] = useState<OperationalSnapshot>(initialSnapshot);
  const [activeModule, setActiveModule] = useState<string>("DASHBOARD");
  const [selectedOfficeScope, setSelectedOfficeScope] = useState<string>("ALL");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const canSwitchOfficeScope =
    user.role === "SYSTEM_ADMIN" ||
    (user.role === "REGIONAL_AUTHORIZER" && user.isRegionalAuthorizer);

  const fetchState = useCallback(
    async (officeParam?: string) => {
      setRefreshing(true);
      try {
        const targetScope = officeParam ?? selectedOfficeScope;
        const query =
          canSwitchOfficeScope && targetScope !== "ALL"
            ? `?officeId=${encodeURIComponent(targetScope)}`
            : "";
        const res = await fetch(`/api/state${query}`, { cache: "no-store" });
        if (res.status === 401) { router.push("/login"); return; }
        const data = await res.json();
        if (res.ok && data.ok) { setUser(data.user); setSnapshot(data.snapshot); }
      } finally { setRefreshing(false); }
    },
    [canSwitchOfficeScope, router, selectedOfficeScope]
  );

  useEffect(() => { fetchState(selectedOfficeScope); }, [fetchState, selectedOfficeScope]);

  const [commsUnread, setCommsUnread] = useState(0);
  const refreshCommsUnread = useCallback(() => {
    fetch("/api/comms?unread=1", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j.ok && setCommsUnread((j.messages || 0) + (j.announcements || 0)))
      .catch(() => {});
  }, []);
  useEffect(() => {
    refreshCommsUnread();
    const t = setInterval(refreshCommsUnread, 60000);
    return () => clearInterval(t);
  }, [refreshCommsUnread]);

  const handleSignOut = async () => {
    try { await forgetClientData(); } catch { /* ignore */ }
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const activeLabel = activeModule === "DASHBOARD" ? "Dashboard" : (NAVIGATION_ITEMS.find((n) => n.key === activeModule)?.label || "BROADVIEW");

  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [userMenu, setUserMenu] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [welcome, setWelcome] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  const pushToast = useCallback((title: string, body?: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, title, body }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4800);
  }, []);

  // One welcome pop-up per browser session.
  useEffect(() => {
    try {
      if (!sessionStorage.getItem("grims_welcome_seen") && !initialUser.mustChangePassword) {
        const t = setTimeout(() => setWelcome(true), 700);
        return () => clearTimeout(t);
      }
    } catch { /* storage unavailable */ }
  }, [initialUser.mustChangePassword]);
  const closeWelcome = () => { setWelcome(false); try { sessionStorage.setItem("grims_welcome_seen", "1"); } catch { /* ignore */ } };

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (headerRef.current && !headerRef.current.contains(e.target as Node)) { setOpenGroup(null); setUserMenu(false); } };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpenGroup(null); setUserMenu(false); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, []);

  const go = (key: string) => { setActiveModule(key); setOpenGroup(null); setUserMenu(false); setMobileMenuOpen(false); if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" }); };
  const labelOf = (key: string) => NAVIGATION_ITEMS.find((n) => n.key === key);
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => canSeeModule(i.key, user)) })).filter((g) => g.items.length > 0);
  const activeGroup = groups.find((g) => g.items.some((i) => i.key === activeModule))?.key;
  const roleText = user.roleLabel || user.role.replace(/_/g, " ").toLowerCase();
  const firstName = (user.fullName || "").replace(/^(Mr|Mrs|Ms|Miss|Dr|Hon)\.?\s+/i, "").split(" ")[0] || "there";
  const openMega = groups.find((g) => g.key === openGroup);

  return (
    <div className="grims-app relative min-h-screen">
      <div aria-hidden className="grims-aurora" />

      {/* ═══ Desktop top navigation ═══ */}
      <header ref={headerRef} onMouseLeave={() => setOpenGroup(null)} className="hidden xl:block sticky top-0 z-40 px-4 pt-3 print:hidden">
        <div className="mx-auto flex max-w-[1480px] items-center gap-3">
          <button type="button" onClick={() => go("DASHBOARD")} className="grims-glass flex shrink-0 items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-4 cursor-pointer">
            <span className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-white p-[3px] shadow-sm">
              <img src={BRAND.emblem} alt="BROADVIEW" className="h-full w-full object-contain" />
            </span>
            <span className="text-left leading-none">
              <span className="block text-[16px] font-black tracking-tight text-[var(--grims-ink)]">BROADVIEW</span>
              <span className="mt-1 block text-[8.5px] font-bold uppercase tracking-[0.2em] text-[var(--grims-gold)]">Lending Platform</span>
            </span>
          </button>

          <nav aria-label="BROADVIEW Primary Navigation" className="grims-glass flex min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full p-1.5">
            <button type="button" onMouseEnter={() => setOpenGroup(null)} onClick={() => go("DASHBOARD")}
              className={`rounded-full px-3.5 py-2 text-[13px] font-bold transition cursor-pointer ${activeModule === "DASHBOARD" ? "bg-[var(--grims-navy)] text-white shadow" : "text-[var(--grims-ink)] hover:bg-black/5"}`}>
              Dashboard
            </button>
            {groups.map((g) => {
              const on = activeGroup === g.key;
              const open = openGroup === g.key;
              const unread = g.key === "g-talk" && commsUnread > 0;
              return (
                <button key={g.key} type="button" aria-expanded={open}
                  onMouseEnter={() => setOpenGroup(g.key)} onClick={() => setOpenGroup(open ? null : g.key)}
                  className={`relative inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-bold transition cursor-pointer ${on ? "bg-[var(--grims-navy)] text-white shadow" : open ? "bg-black/[0.07] text-[var(--grims-ink)]" : "text-[var(--grims-ink)] hover:bg-black/5"}`}>
                  {g.label}
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
                  {unread && <span className="absolute -right-0.5 -top-0.5 min-w-[17px] rounded-full bg-red-500 px-1 text-[9.5px] font-bold leading-[17px] text-white">{commsUnread}</span>}
                </button>
              );
            })}
          </nav>

          <div className="grims-glass flex shrink-0 items-center gap-1.5 rounded-full p-1.5">
            <a href="/?home=1" title="Public website" className="hidden 2xl:inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold text-[var(--grims-ink)] hover:bg-black/5">
              <Globe className="h-3.5 w-3.5" /> Website
            </a>
            <AppFullscreenButton />
            <OfflineSyncAgent />
            <PwaRegistration compact />
            <div className="relative">
              <button type="button" onClick={() => setUserMenu((v) => !v)} aria-label="Account menu"
                className="flex h-9 items-center gap-2 rounded-full bg-[var(--grims-navy)] py-1 pl-1 pr-3 text-white cursor-pointer">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E2C17E] text-[10px] font-black text-[#0F2A4A]">{initials(user.fullName)}</span>
                <span className="hidden 2xl:block max-w-[120px] truncate text-[12px] font-bold">{firstName}</span>
                <ChevronDown className="h-3 w-3 opacity-70" />
              </button>
              {userMenu && (
                <div className="grims-drop absolute right-0 top-[calc(100%+10px)] z-50 w-[270px] rounded-3xl border border-white/80 bg-white/95 p-3 shadow-[0_30px_80px_-24px_rgba(40,30,10,0.45)] backdrop-blur-xl">
                  <div className="flex items-center gap-3 rounded-2xl bg-[var(--grims-bg-subtle)] p-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--grims-navy)] text-[12px] font-black text-white">{initials(user.fullName)}</span>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-bold text-[var(--grims-ink)]">{user.fullName}</div>
                      <div className="truncate text-[11px] capitalize text-[var(--grims-ink-secondary)]">{roleText}{user.isRegionalAuthorizer && user.authorizerSlot ? ` · Authorizer #${user.authorizerSlot}` : ""}</div>
                      <div className="truncate text-[11px] text-[var(--grims-ink-tertiary)]">{user.officeName}</div>
                    </div>
                  </div>
                  <a href="/about" className="mt-2 flex items-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-semibold hover:bg-black/5"><Info className="h-4 w-4 text-[var(--grims-gold)]" /> About BROADVIEW</a>
                  <a href="/?home=1#gallery" className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-semibold hover:bg-black/5"><ImageIcon className="h-4 w-4 text-[var(--grims-gold)]" /> {user.role === "SYSTEM_ADMIN" ? "Manage gallery" : "Photo gallery"}</a>
                  <a href="/offline" className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-semibold hover:bg-black/5"><CloudOff className="h-4 w-4 text-[var(--grims-gold)]" /> Offline desk</a>
                  <button type="button" onClick={handleSignOut} className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer"><LogOut className="h-4 w-4" /> Sign out</button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mega menu */}
        {openMega && (
          <div className="grims-drop mx-auto mt-2 max-w-[1100px]">
            <div className="grid overflow-hidden rounded-[28px] border border-white/80 bg-white/92 shadow-[0_40px_100px_-30px_rgba(40,30,10,0.45)] backdrop-blur-2xl md:grid-cols-[1.35fr_1fr]">
              <div className="p-6">
                <div className="grims-eyebrow">{openMega.label}</div>
                <div className="mt-3 grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {openMega.items.map((it) => {
                    const meta = labelOf(it.key);
                    if (!meta) return null;
                    const Icon = meta.icon;
                    const on = activeModule === it.key;
                    return (
                      <button key={it.key} type="button" onClick={() => go(it.key)}
                        className={`group flex items-start gap-3 rounded-2xl p-3 text-left transition cursor-pointer ${on ? "bg-[var(--grims-navy)] text-white" : "hover:bg-[var(--grims-bg-subtle)]"}`}>
                        <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition group-hover:scale-110 ${on ? "bg-white/15" : "bg-[var(--grims-gold-muted)]"}`}>
                          <Icon className={`h-[18px] w-[18px] ${on ? "text-[#E2C17E]" : "text-[var(--grims-gold)]"}`} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[14px] font-extrabold tracking-tight">{meta.label}</span>
                          <span className={`mt-0.5 block text-[12px] leading-snug ${on ? "text-white/70" : "text-[var(--grims-ink-secondary)]"}`}>{it.blurb}</span>
                        </span>
                      </button>
                    );
                  })}
                  {openMega.key === "g-admin" && user.role === "SYSTEM_ADMIN" && (
                    <a href="/?home=1#gallery" className="group flex items-start gap-3 rounded-2xl p-3 text-left transition hover:bg-[var(--grims-bg-subtle)]">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--grims-gold-muted)] transition group-hover:scale-110"><ImageIcon className="h-[18px] w-[18px] text-[var(--grims-gold)]" /></span>
                      <span><span className="block text-[14px] font-extrabold tracking-tight">Public gallery</span><span className="mt-0.5 block text-[12px] leading-snug text-[var(--grims-ink-secondary)]">Add or remove homepage photos</span></span>
                    </a>
                  )}
                </div>
              </div>
              <div className="relative hidden min-h-[240px] md:block">
                <TopicArt topic={openMega.key as TopicKey} className="absolute inset-0 h-full w-full" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B1626]/92 via-[#0B1626]/45 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 text-white">
                  <div className="text-[22px] font-black leading-[1.05] tracking-[-0.03em]">{openMega.label}</div>
                  <p className="mt-2 text-[12.5px] leading-snug text-white/80">{openMega.blurb}</p>
                  <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[12px] font-bold text-[var(--grims-ink)]">Explore <ArrowRight className="h-3.5 w-3.5" /></span>
                </div>
              </div>
            </div>
          </div>
        )}
        {refreshing && <div className="absolute inset-x-4 bottom-0 h-[2px] overflow-hidden rounded-full"><div className="h-full w-1/3 bg-[var(--grims-gold)] animate-[grimsSlide_1.1s_ease-in-out_infinite]" /></div>}
      </header>

      {/* ═══ Mobile header ═══ */}
      <header className="xl:hidden sticky top-0 z-40 px-3 pt-2 print:hidden" style={{ paddingTop: "max(8px, env(safe-area-inset-top))" }}>
        <div className="grims-glass flex h-14 items-center gap-3 rounded-full px-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white p-[3px] shadow-sm"><img src={BRAND.emblem} alt="BROADVIEW" className="h-full w-full object-contain" /></span>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-[9px] font-bold uppercase tracking-[0.2em] text-[var(--grims-gold)]">BROADVIEW</div>
            <div className="truncate text-sm font-extrabold text-[var(--grims-ink)]">{activeLabel}</div>
          </div>
          <button type="button" onClick={() => fetchState()} aria-label="Refresh" className="rounded-full p-2 text-[var(--grims-ink-secondary)] hover:bg-black/5">
            <RefreshCw className={`h-5 w-5 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <button type="button" onClick={() => setMobileMenuOpen(true)} aria-label="Open menu" className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--grims-navy)] text-xs font-black text-white">{initials(user.fullName)}</button>
        </div>
      </header>

      {/* ═══ Content ═══ */}
      <main className="relative z-10 mx-auto w-full max-w-[1480px] px-3 pt-5 pb-28 sm:px-6 lg:px-8 xl:pt-8 xl:pb-12">
        {/* Page title strip */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 print:hidden">
          <div className="min-w-0">
            {activeModule !== "DASHBOARD" ? (
              <>
                <div className="grims-eyebrow flex items-center gap-2"><span className="grims-live-dot" />{user.officeName}</div>
                <h1 key={activeModule} className="grims-display grims-fade-in mt-2 text-[clamp(34px,5.5vw,64px)] text-[var(--grims-ink)]">{activeLabel}</h1>
              </>
            ) : (
              <div className="grims-eyebrow flex items-center gap-2"><span className="grims-live-dot" />Live · {user.officeName}</div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {canSwitchOfficeScope ? (
              <label className="grims-glass flex items-center gap-2 rounded-full px-4 py-2 text-[13px]">
                <Building2 className="h-3.5 w-3.5 text-[var(--grims-gold)]" />
                <select value={selectedOfficeScope} onChange={(e) => { setSelectedOfficeScope(e.target.value); pushToast("Switching office view", e.target.value === "ALL" ? "Showing all district offices." : "Showing the selected office."); }}
                  className="max-w-[210px] cursor-pointer truncate bg-transparent text-[13px] font-bold focus:outline-none !border-0 !shadow-none">
                  <option value="ALL">All offices</option>
                  {snapshot.offices.map((o) => <option key={o.id} value={o.id}>{o.officeName} ({o.officeCode})</option>)}
                </select>
              </label>
            ) : (
              <div className="grims-glass flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-[12px] font-bold" title="Locked to your assigned office">
                <Lock className="h-3 w-3 text-[var(--grims-gold)]" />{user.officeName}
              </div>
            )}
            <button type="button" onClick={async () => { await fetchState(); pushToast("Up to date", "Latest data loaded from the server."); }} title="Refresh"
              className="grims-glass inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--grims-ink-secondary)] hover:text-[var(--grims-ink)] cursor-pointer">
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

          <div key={activeModule} className="grims-page relative z-10">
          {activeModule === "DASHBOARD" && (
            <DashboardOverview user={user} scopeMode={snapshot.scopeMode} effectiveOfficeFilter={snapshot.effectiveOfficeFilter}
              metrics={snapshot.metrics} offices={snapshot.offices} regionalAuthorizers={snapshot.regionalAuthorizers}
              staff={snapshot.users} documents={snapshot.documents} auditLogs={snapshot.auditLogs}
              notifications={snapshot.notifications} onNavigateModule={(mod) => setActiveModule(mod)} />
          )}
          {activeModule === "OFFICE_MANAGEMENT" && (
            <OfficeManagementView user={user} offices={snapshot.offices} staffList={snapshot.users} onRefresh={() => fetchState()} />
          )}
          {activeModule === "STAFF_MANAGEMENT" && (
            <StaffManagementView user={user} staffList={snapshot.users} offices={snapshot.offices} auditLogs={snapshot.auditLogs} onRefresh={() => fetchState()} />
          )}
          {(activeModule === "DOCUMENT_VAULT" || activeModule === "AUTHORIZATION_CENTRE") && (
            <DocumentVaultAndAuthView
              mode={activeModule === "AUTHORIZATION_CENTRE" ? "AUTHORIZATION_CENTRE" : "DOCUMENT_VAULT"}
              user={user} documents={snapshot.documents} authorizations={snapshot.authorizations}
              offices={snapshot.offices} regionalAuthorizers={snapshot.regionalAuthorizers} onRefresh={() => fetchState()} />
          )}
          {activeModule === "REPAYMENT_TRACKING" && <LedgerRegisterView mode="REPAYMENTS" onOpenFieldOps={() => setActiveModule("FIELD_OPERATIONS")} />}
          {activeModule === "COLLECTIONS_RECEIPTS" && <LedgerRegisterView mode="COLLECTIONS" onOpenFieldOps={() => setActiveModule("FIELD_OPERATIONS")} />}
          {activeModule === "CLIENT_REGISTER" && <LedgerRegisterView mode="CLIENTS" onOpenFieldOps={() => setActiveModule("FIELD_OPERATIONS")} />}
          {activeModule === "FIELD_OPERATIONS" && <FieldOperationsView user={user} />}
          {activeModule === "LOAN_MANAGEMENT" && <LoanManagementView />}
          {activeModule === "REPORTS_ANALYTICS" && <ReportsAnalyticsView />}
          {activeModule === "STAFF_KPI" && canSeeModule("STAFF_KPI", user) && <StaffKpiView crossOffice={canSwitchOfficeScope || user.role === "REGIONAL_MONITORING_OFFICER"} />}
          {activeModule === "OFFLINE_ACTIVITY" && user.role === "SYSTEM_ADMIN" && <OfflineActivityView />}
          {activeModule === "PHYSICAL_RECEIPTS" && <PhysicalReceiptsView />}
          {activeModule === "MAIL_INBOX" && <MailInboxView onUnreadChange={refreshCommsUnread} />}
          {activeModule === "COMMUNICATION_CENTRE" && <CommunicationCentreView onUnreadChange={refreshCommsUnread} />}
          {activeModule === "AUDIT_LOGS" && <AuditLogsView user={user} auditLogs={snapshot.auditLogs} offices={snapshot.offices} />}
          {!["DASHBOARD","OFFICE_MANAGEMENT","STAFF_MANAGEMENT","DOCUMENT_VAULT","AUTHORIZATION_CENTRE","AUDIT_LOGS","FIELD_OPERATIONS","REPAYMENT_TRACKING","COLLECTIONS_RECEIPTS","CLIENT_REGISTER","LOAN_MANAGEMENT","REPORTS_ANALYTICS","STAFF_KPI","OFFLINE_ACTIVITY","PHYSICAL_RECEIPTS","MAIL_INBOX","COMMUNICATION_CENTRE"].includes(activeModule) && (
            <FutureModulesAndSettingsView moduleKey={activeModule} user={user} clients={snapshot.clients} loans={snapshot.loans}
              repaymentSchedules={snapshot.repaymentSchedules} collections={snapshot.collections} fieldVisits={snapshot.fieldVisits}
              announcements={snapshot.announcements} notifications={snapshot.notifications} roles={snapshot.roles} systemSettings={snapshot.systemSettings} />
          )}
          </div>
      </main>

      {/* ═══ Mobile bottom tab bar ═══ */}
      <nav className="xl:hidden fixed bottom-0 inset-x-0 z-40 px-3 print:hidden" style={{ paddingBottom: "max(10px, env(safe-area-inset-bottom))" }}>
        <div className="grims-glass grid grid-cols-6 rounded-full p-1.5">
          {([
            ["DASHBOARD", "Home", LayoutDashboard],
            ["FIELD_OPERATIONS", "Clients", MapPin],
            ["PHYSICAL_RECEIPTS", "Receipts", FileSpreadsheet],
            ["MAIL_INBOX", "Inbox", Mail],
            ["COMMUNICATION_CENTRE", "Messages", MessageSquare],
          ] as const).map(([key, label, Icon]) => {
            const on = activeModule === key;
            return (
              <button key={key} type="button" onClick={() => go(key)}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-full py-2 text-[10px] font-bold transition ${on ? "bg-[var(--grims-navy)] text-white" : "text-[var(--grims-ink-secondary)]"}`}>
                <span className="relative">
                  <Icon className="h-[18px] w-[18px]" />
                  {(key === "COMMUNICATION_CENTRE" || key === "MAIL_INBOX") && commsUnread > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] rounded-full bg-red-500 px-1 text-[9px] font-bold leading-4 text-white">{commsUnread}</span>
                  )}
                </span>
                {label}
              </button>
            );
          })}
          <button type="button" onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 rounded-full py-2 text-[10px] font-bold text-[var(--grims-ink-secondary)]">
            <Menu className="h-[18px] w-[18px]" />More
          </button>
        </div>
      </nav>

      {/* ═══ Mobile "More" sheet — grouped like the desktop mega menu ═══ */}
      {mobileMenuOpen && (
        <div className="xl:hidden fixed inset-0 z-50 flex flex-col bg-[rgba(20,16,8,0.45)] backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)}>
          <div className="grims-pop mt-auto max-h-[92vh] overflow-y-auto rounded-t-[28px] bg-[#F7F4EC] shadow-2xl" style={{ paddingBottom: "env(safe-area-inset-bottom)" }} onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 border-b border-black/5 bg-[#F7F4EC] px-4 pb-3 pt-2">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-black/15" />
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--grims-navy)] text-sm font-black text-white">{initials(user.fullName)}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-extrabold">{user.fullName}</div>
                  <div className="truncate text-[11px] capitalize text-[var(--grims-ink-secondary)]">{roleText} · {user.officeName}</div>
                </div>
                <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close" className="rounded-full bg-black/5 p-2"><X className="h-4 w-4" /></button>
              </div>
            </div>
            <div className="space-y-5 p-4">
              {canSwitchOfficeScope && (
                <label className="flex items-center gap-2 rounded-2xl border border-black/10 bg-white px-3 py-2.5 text-xs">
                  <Building2 className="h-4 w-4 text-[var(--grims-gold)]" />
                  <span className="font-medium text-[var(--grims-ink-secondary)]">Viewing</span>
                  <select value={selectedOfficeScope} onChange={(e) => setSelectedOfficeScope(e.target.value)} className="min-w-0 flex-1 bg-transparent font-bold focus:outline-none">
                    <option value="ALL">All offices</option>
                    {snapshot.offices.map((o) => <option key={o.id} value={o.id}>{o.officeName}</option>)}
                  </select>
                </label>
              )}
              <button type="button" onClick={() => go("DASHBOARD")} className="flex w-full items-center gap-3 rounded-2xl bg-[var(--grims-navy)] px-4 py-3.5 text-left text-white">
                <LayoutDashboard className="h-5 w-5 text-[#E2C17E]" /><span className="text-sm font-extrabold">Dashboard</span>
              </button>
              {groups.map((g) => (
                <div key={g.key}>
                  <div className="grims-eyebrow mb-2 px-1">{g.label}</div>
                  <div className="grid grid-cols-3 gap-2">
                    {g.items.map((it) => {
                      const meta = labelOf(it.key);
                      if (!meta) return null;
                      const Icon = meta.icon;
                      const on = activeModule === it.key;
                      return (
                        <button key={it.key} type="button" onClick={() => go(it.key)}
                          className={`relative flex flex-col items-center gap-1.5 rounded-2xl border px-1 py-3 text-center text-[11px] font-bold leading-tight transition ${on ? "border-[var(--grims-navy)] bg-[var(--grims-navy)] text-white" : "border-black/8 bg-white text-[var(--grims-ink)] active:bg-black/5"}`}>
                          <Icon className={`h-5 w-5 ${on ? "text-[#E2C17E]" : "text-[var(--grims-gold)]"}`} />
                          {meta.label}
                          {(it.key === "COMMUNICATION_CENTRE" || it.key === "MAIL_INBOX") && commsUnread > 0 && (
                            <span className="absolute right-2 top-2 rounded-full bg-red-500 px-1.5 text-[9px] font-bold text-white">{commsUnread}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="grid grid-cols-2 gap-2">
                <a href="/about" className="flex items-center gap-2 rounded-2xl border border-black/10 bg-white px-3 py-3 text-[13px] font-bold"><Info className="h-4 w-4 text-[var(--grims-gold)]" />About</a>
                <a href="/?home=1#gallery" className="flex items-center gap-2 rounded-2xl border border-black/10 bg-white px-3 py-3 text-[13px] font-bold"><ImageIcon className="h-4 w-4 text-[var(--grims-gold)]" />Gallery</a>
              </div>
              <a href="/offline" className="flex items-center gap-3 rounded-2xl border border-black/10 bg-white px-3 py-3 text-sm">
                <CloudOff className="h-5 w-5 text-[var(--grims-gold)]" />
                <span className="flex-1"><span className="block font-bold">Offline desk</span><span className="block text-[11px] text-[var(--grims-ink-tertiary)]">Clients, receipts and documents without internet</span></span>
              </a>
              <div className="flex items-center justify-between rounded-2xl border border-black/10 bg-white px-3 py-2">
                <span className="text-xs text-[var(--grims-ink-secondary)]">Install BROADVIEW on this phone</span>
                <PwaRegistration compact />
              </div>
              <button type="button" onClick={handleSignOut} className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-sm font-bold text-red-600">
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastStack toasts={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
      {welcome && <WelcomeModal name={firstName} role={roleText} office={user.officeName} onClose={closeWelcome} onGo={(k) => { closeWelcome(); go(k); }} />}
      {!user.mustChangePassword && <AssistantChat firstName={firstName} roleLabel={roleText} />}
    </div>
  );
}

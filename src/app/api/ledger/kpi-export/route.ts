export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { buildLedgerAnalytics } from "@/lib/server/ledger-analytics";
import { buildKpiPdf, buildKpiXlsx, type KpiExportInput } from "@/lib/server/kpi-export";
import { notesForMonth } from "@/lib/server/kpi-notes";
import { canViewStaffKpis } from "@/lib/server/rbac";
import { OFFICE_LABELS } from "@/lib/shared/ledger";
import { appendAuditLog } from "@/lib/server/db";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/kpi-export?month=YYYY-MM&officeId=&format=xlsx|pdf — download the staff scorecard. */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  if (!canViewStaffKpis(user)) return NextResponse.json({ ok: false, message: "You can't view the staff scorecard." }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const format = sp.get("format") === "pdf" ? "pdf" : "xlsx";
  const officeId = sp.get("officeId") || null;
  const a = buildLedgerAnalytics(user, officeId, sp.get("month"));
  const nr = notesForMonth(user, a.selectedMonth);
  const input: KpiExportInput = {
    monthLabel: a.staff.month,
    scopeLabel: officeId ? (officeId === "UNASSIGNED" ? "Unassigned loans" : OFFICE_LABELS[officeId] || officeId) : "All offices in your view",
    generatedBy: `${user.fullName} (${user.employeeId})`,
    frozen: a.frozen,
    review: nr.ok ? nr.review : null,
    visitTarget: a.kpiVisitTarget,
    rows: a.staff.byAssignedTo as never,
    targets: a.kpiTargets as never,
    measures: (a.kpiMeasures as { measure: string; target: string; weight: number; kind: string }[]).map((m) => ({ measure: m.measure, target: m.target, weight: m.weight, kind: m.kind })),
    notes: nr.ok ? nr.notes : [],
  };
  const buf = format === "pdf" ? await buildKpiPdf(input) : await buildKpiXlsx(input);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "LEDGER_EXPORTED", recordReference: `kpi-export/${a.selectedMonth}`,
    summary: `${user.fullName} exported the ${a.staff.month} staff scorecard (${format.toUpperCase()}${a.frozen ? ", frozen figures" : ", live figures"}).`,
  });
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="GRIMS_Staff_Scorecard_${a.selectedMonth}.${format}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

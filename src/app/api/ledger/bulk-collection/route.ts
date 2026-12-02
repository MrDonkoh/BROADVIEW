export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { recordBulkGroupCollection, computeLoan, type CollectionMethod } from "@/lib/tenant/ledger";
import { canAccessOfficeRecord } from "@/lib/server/rbac";
import { clients, collections, groups, loans } from "../../../../../db/tenant-schema/schema";
import { requireUser } from "../_shared";

/**
 * GET /api/ledger/bulk-collection?groupId=... — the group's members with
 * their disbursed loans' current outstanding balance, for the collection
 * sheet UI.
 * POST /api/ledger/bulk-collection — post the filled-in sheet; one
 * recordPayment() per row, partial success reported per row.
 */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const groupId = new URL(req.url).searchParams.get("groupId") || "";
  const db = getTenantDb();

  const [group] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!group || !canAccessOfficeRecord(user, group.officeId)) {
    return NextResponse.json({ ok: false, message: "Group not found in your office scope." }, { status: 404 });
  }

  const rows = await db
    .select({ loan: loans, client: clients })
    .from(loans)
    .innerJoin(clients, eq(loans.clientId, clients.id))
    .where(eq(clients.groupId, groupId));

  const disbursed = rows.filter((r) => r.loan.status === "DISBURSED");
  const loanIds = disbursed.map((r) => r.loan.id);
  const allCollections = loanIds.length ? await db.select().from(collections).where(inArray(collections.loanId, loanIds)) : [];
  const members = disbursed.map((r) => {
    const loanCollections = allCollections.filter((c) => c.loanId === r.loan.id);
    return { loan: r.loan, client: r.client, computed: computeLoan(r.loan, loanCollections) };
  });

  return NextResponse.json({ ok: true, group, members });
});

export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const groupId = String(body.groupId || "");
  const rows = Array.isArray(body.rows) ? body.rows : [];
  const db = getTenantDb();

  const r = await recordBulkGroupCollection(
    db,
    user,
    groupId,
    rows.map((row: Record<string, unknown>) => ({
      loanId: String(row.loanId || ""),
      amountGhs: Number(row.amountGhs),
      method: (row.method as CollectionMethod) || "CASH",
      momoProvider: (row.momoProvider as string | null) ?? null,
      momoReference: (row.momoReference as string | null) ?? null,
    }))
  );
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, results: r.results });
});

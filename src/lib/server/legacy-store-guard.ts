import { NextResponse } from "next/server";

/**
 * GRIMS's original data layer (`db.ts`, `ledger-store.ts`, etc.) reads and
 * writes ONE shared JSON file for the whole process — there is no tenant
 * scoping. Phase 1 of the BROADVIEW rework ported login/session/branding
 * to per-tenant Postgres, but porting the rest of the legacy app (ledger,
 * staff, offices, documents, comms, offline sync, gallery) is follow-on
 * work. Until that's done, any route still backed by that shared JSON file
 * must not run in a multi-tenant deployment — two different tenants would
 * silently read and write the exact same data.
 *
 * Call sites use `if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();`
 * as the first line of every such handler — NOT a bare unconditional
 * `return legacyJsonStoreDisabled();`. A bare unconditional return makes
 * everything after it in the function provably unreachable, and
 * TypeScript does not apply control-flow narrowing (null checks, etc.)
 * inside code it can prove is dead — which breaks type-checking for the
 * untouched legacy code kept below the guard as reference. Gating behind
 * this opaque (non-literal) boolean keeps that code a normal, reachable,
 * fully-narrowed branch as far as the compiler is concerned, while still
 * always short-circuiting at runtime.
 */
export function shouldDisableLegacyJsonStore(): boolean {
  return true;
}

export function legacyJsonStoreDisabled(): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      code: "NOT_YET_MULTI_TENANT",
      message:
        "This feature still uses GRIMS's original shared data store and has not been ported to per-tenant Postgres yet. It's disabled here to avoid leaking data between tenants.",
    },
    { status: 501 }
  );
}

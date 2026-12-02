"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Loader2, Maximize2, Minimize2, RefreshCw, Save, Search, Sheet, ShieldCheck } from "lucide-react";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";
import "@univerjs/preset-sheets-core/lib/index.css";
import "@univerjs/preset-sheets-filter/lib/index.css";
import "@univerjs/preset-sheets-sort/lib/index.css";
import "@univerjs/preset-sheets-find-replace/lib/index.css";
import "@univerjs/preset-sheets-data-validation/lib/index.css";
import "@univerjs/preset-sheets-conditional-formatting/lib/index.css";
import "@univerjs/preset-sheets-hyper-link/lib/index.css";
import "@univerjs/preset-sheets-note/lib/index.css";
import "@univerjs/preset-sheets-drawing/lib/index.css";
import "@univerjs/preset-sheets-table/lib/index.css";

type Meta = {
  loanSheets: Array<{
    id: string; name: string; defaultProduct: string | null; firstDataRow: number; lastRow: number; loans: number;
    columns: Array<{ key: string; col: number; label: string; editable: boolean }>;
  }>;
  lists: { offices: string[]; loanTypes: string[] };
  loans: number;
  payments: number;
  comments: number;
  templateVersion: string;
};
type CellLike = { v?: unknown; p?: { body?: { dataStream?: string } } };
type SaveResult = { updated: number; created: number; unchanged: number; skipped: string[]; errors: string[] };

const cellValue = (c?: CellLike) => {
  if (!c) return null;
  if (c.v !== undefined && c.v !== null) return c.v;
  const ds = c.p?.body?.dataStream;
  return ds ? ds.replace(/\r\n$/, "").replace(/[\r\n]+$/, "") : null;
};

export function LoanManagementView() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const apiRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const univerRef = useRef<any>(null);
  const metaRef = useRef<Meta | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const originalRef = useRef<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "err" | "info"; text: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [fullScreen, setFullScreen] = useState(false);
  const [isPhone, setIsPhone] = useState(false);

  // Track small screens so the sheet can open zoomed out and the controls can adapt.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const apply = () => setIsPhone(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  /**
   * Full screen fills the browser window from inside the page instead of using the
   * browser's Fullscreen API. The API renders only the fullscreen element, which hides
   * the drop-down lists and the right-click menu, because the spreadsheet draws those
   * in a layer attached to the page body. Staying in the normal page keeps them usable.
   */
  useEffect(() => {
    if (!fullScreen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFullScreen(false); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [fullScreen]);

  /**
   * The sheet measures itself from the window, so when we change its size (entering or
   * leaving full screen) we tell it to re-measure a few times as the layout settles.
   * This only fires the nudges on a timer — it must never listen for resize and then
   * dispatch resize, which would loop.
   */
  useEffect(() => {
    const nudge = () => window.dispatchEvent(new Event("resize"));
    const timers = [0, 60, 240, 500].map((d) => window.setTimeout(nudge, d));
    return () => timers.forEach(clearTimeout);
  }, [fullScreen]);

  /**
   * The spreadsheet's own View tab has a full-screen button that uses the browser's
   * Fullscreen API. In that mode the ribbon drop-downs (Start, Insert, Formulas, Data)
   * can't be opened, because they are drawn in a layer attached to the page, which the
   * browser hides outside the full-screened element. So whenever the sheet goes into
   * browser full screen, we leave it at once and switch on our own in-page full screen
   * instead, which fills the window and keeps every menu working.
   */
  useEffect(() => {
    const onFsChange = () => {
      const el = document.fullscreenElement;
      const host = hostRef.current;
      if (el && host && (el === host || el.contains(host) || host.contains(el))) {
        document.exitFullscreen?.().catch(() => {});
        setFullScreen(true);
      }
      window.dispatchEvent(new Event("resize"));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  /** Reads the editable columns of every LOAN REGISTER row into plain objects. */
  const readRows = useCallback(() => {
    const api = apiRef.current, m = metaRef.current;
    if (!api || !m) return [];
    const snap = api.getActiveWorkbook()?.save();
    const rows: Array<Record<string, unknown>> = [];
    for (const ls of m.loanSheets) {
      // Each sheet keeps the layout of the E-Tool Ledger, so each has its own columns.
      const ln = ls.columns.find((c) => c.key === "loanNumber")!;
      const editable = ls.columns.filter((c) => c.editable);
      const cellData: Record<string, Record<string, CellLike>> = snap?.sheets?.[ls.id]?.cellData || {};
      for (const [r, row] of Object.entries(cellData)) {
        if (Number(r) < ls.firstDataRow) continue;
        const loanNumber = cellValue(row[ln.col]);
        if (loanNumber === null || String(loanNumber).trim() === "") continue;
        const out: Record<string, unknown> = { loanNumber: String(loanNumber).trim() };
        for (const c of editable) out[c.key] = cellValue(row[c.col]);
        if (ls.defaultProduct && !out.product) out.product = ls.defaultProduct;
        rows.push(out);
      }
    }
    return rows;
  }, []);

  useEffect(() => {
    // On phones the spreadsheet canvas can't be panned by touch, so we show a scrollable
    // read-only table instead (below) and never mount the heavy editor here.
    if (isPhone) { setLoading(false); return; }
    let disposed = false;
    (async () => {
      setLoading(true);
      setMsg(null);
      try {
        const [res, presets, mods, locs] = await Promise.all([
          fetch("/api/ledger/workbook", { cache: "no-store" }).then((r) => r.json()),
          import("@univerjs/presets"),
          Promise.all([
            import("@univerjs/preset-sheets-core"),
            import("@univerjs/preset-sheets-filter"),
            import("@univerjs/preset-sheets-sort"),
            import("@univerjs/preset-sheets-find-replace"),
            import("@univerjs/preset-sheets-data-validation"),
            import("@univerjs/preset-sheets-conditional-formatting"),
            import("@univerjs/preset-sheets-hyper-link"),
            import("@univerjs/preset-sheets-note"),
            import("@univerjs/preset-sheets-drawing"),
            import("@univerjs/preset-sheets-table"),
          ]),
          Promise.all([
            import("@univerjs/preset-sheets-core/locales/en-US"),
            import("@univerjs/preset-sheets-filter/locales/en-US"),
            import("@univerjs/preset-sheets-sort/locales/en-US"),
            import("@univerjs/preset-sheets-find-replace/locales/en-US"),
            import("@univerjs/preset-sheets-data-validation/locales/en-US"),
            import("@univerjs/preset-sheets-conditional-formatting/locales/en-US"),
            import("@univerjs/preset-sheets-hyper-link/locales/en-US"),
            import("@univerjs/preset-sheets-note/locales/en-US"),
            import("@univerjs/preset-sheets-drawing/locales/en-US"),
            import("@univerjs/preset-sheets-table/locales/en-US"),
          ]),
        ]);
        if (disposed) return;
        if (!res.ok) throw new Error(res.message || "Could not load the ledger.");
        if (!hostRef.current) return;
        const [core, filter, sort, find, dv, cf, link, note, drawing, table] = mods;
        const { createUniver, LocaleType, mergeLocales } = presets;
        // Always a white, Excel-like sheet — even when the Mac/browser is in dark mode
        for (const [name, content] of [["color-scheme", "only light"], ["darkreader-lock", ""]]) {
          if (!document.head.querySelector(`meta[name="${name}"]`)) {
            const meta = document.createElement("meta");
            meta.name = name;
            meta.content = content;
            document.head.appendChild(meta);
          }
        }
        // Formula calculations run in a background worker so the sheet never freezes the screen
        let worker: Worker | undefined;
        try {
          worker = new Worker(new URL("./univer.worker.ts", import.meta.url), { type: "module" });
        } catch (e) {
          console.warn("Background calculation unavailable; calculating on the main thread.", e);
        }
        workerRef.current = worker || null;
        const { univer, univerAPI } = createUniver({
          darkMode: false,
          locale: LocaleType.EN_US,
          locales: { [LocaleType.EN_US]: mergeLocales(...locs.map((l) => l.default)) },
          presets: [
            core.UniverSheetsCorePreset({ ...(worker ? { workerURL: worker } : {}), container: hostRef.current, header: true, toolbar: true, formulaBar: true, footer: { sheetBar: true, statisticBar: true, menus: true, zoomSlider: true } }),
            filter.UniverSheetsFilterPreset(),
            sort.UniverSheetsSortPreset(),
            find.UniverSheetsFindReplacePreset(),
            dv.UniverSheetsDataValidationPreset(),
            cf.UniverSheetsConditionalFormattingPreset(),
            link.UniverSheetsHyperLinkPreset(),
            note.UniverSheetsNotePreset(),
            drawing.UniverSheetsDrawingPreset(),
            table.UniverSheetsTablePreset(),
          ],
        });
        try { univerAPI.toggleDarkMode?.(false); } catch { /* older API */ }
        univerRef.current = univer;
        apiRef.current = univerAPI;
        metaRef.current = res.meta;
        const wb = univerAPI.createWorkbook(res.workbook);
        // Drop-down lists (like Excel Data Validation) for Product Type, District Office and Gender
        try {
          const m: Meta = res.meta;
          const lists: Record<string, string[]> = { clientType: m.lists.loanTypes, office: [...m.lists.offices] };
          for (const ls of m.loanSheets) {
            const ws = wb.getSheetBySheetId(ls.id);
            if (!ws) continue;
            for (const [key, values] of Object.entries(lists)) {
              const col = ls.columns.find((c) => c.key === key);
              if (!col) continue;
              const rule = univerAPI.newDataValidation().requireValueInList(values, false, true).setAllowBlank(true).build();
              ws.getRange(ls.firstDataRow, col.col, ls.lastRow - ls.firstDataRow, 1).setDataValidation(rule);
            }
          }
        } catch (e) {
          console.warn("Could not add drop-down lists", e);
        }
        setMeta(res.meta);
        setCanEdit(!!res.canEdit);
        // remember what was loaded so Save only sends rows that changed
        setTimeout(() => {
          const m = new Map<string, string>();
          for (const r of readRows()) m.set(String(r.loanNumber), JSON.stringify(r));
          originalRef.current = m;
        }, 0);
      } catch (e) {
        setMsg({ tone: "err", text: e instanceof Error ? e.message : "Could not open the spreadsheet." });
      } finally {
        if (!disposed) setLoading(false);
      }
    })();
    return () => {
      disposed = true;
      const u = univerRef.current;
      univerRef.current = null;
      // dispose after React finishes this render (avoids the "unmount while rendering" warning)
      const w = workerRef.current;
      workerRef.current = null;
      setTimeout(() => { try { u?.dispose(); } catch { /* ignore */ } try { w?.terminate(); } catch { /* ignore */ } }, 0);
      apiRef.current = null;
    };
  }, [reloadKey, readRows, isPhone]);

  const save = async () => {
    const rows = readRows();
    const orig = originalRef.current;
    const seen = new Set<string>();
    const changed = rows.filter((r) => {
      const k = String(r.loanNumber);
      if (seen.has(k)) return false;
      seen.add(k);
      return orig.get(k) !== JSON.stringify(r);
    });
    const dupes = rows.length - seen.size;
    if (!changed.length) {
      setMsg({ tone: "info", text: "No changes to save." });
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch("/api/ledger/workbook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: changed }) });
      const j = (await r.json()) as SaveResult & { ok: boolean; message?: string };
      if (!j.ok) throw new Error(j.message || "Save failed.");
      for (const row of changed) orig.set(String(row.loanNumber), JSON.stringify(row));
      const parts = [`${j.updated} loan(s) updated`, `${j.created} added`];
      if (j.unchanged) parts.push(`${j.unchanged} unchanged`);
      if (dupes) parts.push(`${dupes} duplicate loan number row(s) ignored`);
      const issues = [...j.skipped.map((s) => `Skipped ${s}`), ...j.errors];
      setMsg({ tone: issues.length ? "err" : "ok", text: `Saved to GRIMS: ${parts.join(", ")}.${issues.length ? " " + issues.slice(0, 5).join("; ") : ""} Every change is in the Audit Log.` });
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "Save failed." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={fullScreen ? "fixed inset-0 z-50 flex flex-col gap-2 overflow-hidden bg-white p-2 sm:p-3" : "space-y-3"}>
      <div className={`flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white shadow-sm ${fullScreen ? "p-2" : "p-3"}`}>
        <div className="flex items-center gap-2">
          <Sheet className="h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">Loan Management — Repayment Ledger (spreadsheet)</h2>
            <p className={`text-xs text-slate-500 ${fullScreen ? "hidden" : "hidden sm:block"}`}>
              {meta ? `${meta.loanSheets.map((ls) => `${ls.loans} on ${ls.name}`).join(" · ")} · ${meta.payments} repayments · ${meta.comments} comments. ` : ""}
              Laid out as the E-Tool Ledger: the same columns and formulas, with the comment on each instalment (hover a cell with a red corner to read it). Loan details save back to GRIMS; repayments are recorded only with receipts in Field Operations and then appear in the next free instalment column.
            </p>
            <p className={`text-xs text-slate-500 sm:hidden ${fullScreen ? "hidden" : ""}`}>
              On a phone the ledger opens as a scrollable, searchable table — swipe left/right to see all columns. Open GRIMS on a computer for the full editable spreadsheet, or tap Download Excel.
            </p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          {canEdit && (
            <button onClick={save} disabled={saving || loading} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save changes to ledger
            </button>
          )}
          <a href="/api/ledger/export" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Download className="h-4 w-4" /> Download Excel
          </a>
          {!isPhone && (
            <>
              <button onClick={() => setReloadKey((k) => k + 1)} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                <RefreshCw className="h-4 w-4" /> Reload
              </button>
              <button
                onClick={() => setFullScreen((v) => !v)}
                title={fullScreen ? "Leave full screen (Esc)" : "Fill the screen — drop-downs and right-click keep working"}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {fullScreen ? <><Minimize2 className="h-4 w-4" /> Exit full screen</> : <><Maximize2 className="h-4 w-4" /> Full screen</>}
              </button>
            </>
          )}
        </div>
      </div>
      {msg && (
        <div className={`rounded-lg border px-3 py-2 text-xs ${msg.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : msg.tone === "err" ? "border-red-200 bg-red-50 text-red-700" : "border-slate-200 bg-slate-50 text-slate-700"}`}>
          {msg.text}
        </div>
      )}
      {!canEdit && !loading && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <ShieldCheck className="h-4 w-4" /> View-only: your role can work with the sheet but cannot save changes to the ledger.
        </div>
      )}
      {isPhone ? (
        <PhoneLedgerTable />
      ) : (
        <div
          className={`relative overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm ${fullScreen ? "flex-1" : ""}`}
          style={fullScreen
            ? { minHeight: 0, colorScheme: "only light", background: "#ffffff" }
            : { height: "calc(100vh - 230px)", minHeight: 520, colorScheme: "only light", background: "#ffffff" }}
        >
          {loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/80 text-sm text-slate-600">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Opening the ledger spreadsheet…
            </div>
          )}
          <div key={reloadKey} ref={hostRef} className="h-full w-full bg-white" style={{ colorScheme: "only light" }} />
        </div>
      )}
    </div>
  );
}

/**
 * Phone view of the ledger: a read-only, touch-scrollable table. The Univer spreadsheet
 * is built for a mouse — on a phone every touch lands as a cell selection and nothing
 * scrolls — so phones get this instead. Editing and receipts stay on a computer / Field Ops.
 */
type PhoneRow = {
  loan: { loanNumber: string; clientName: string; productCode: string; officeId: string | null; phone: string | null };
  computed: { outstanding: number; arrears: number | null; status: string; instalment: number | null; lastPaymentDate: string | null };
};
function PhoneLedgerTable() {
  const [rows, setRows] = useState<PhoneRow[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    const t = setTimeout(async () => {
      setLoading(true); setError(null);
      try {
        const r = await fetch(`/api/ledger/loans?${new URLSearchParams({ q, limit: "500" })}`, { cache: "no-store" });
        const d = await r.json();
        if (off) return;
        if (!r.ok || !d.ok) throw new Error(d.message || "Could not load the ledger.");
        setRows(d.items || []); setTotal(d.total || (d.items || []).length);
      } catch (e) {
        if (!off) setError(e instanceof Error ? e.message : "Could not load the ledger.");
      } finally {
        if (!off) setLoading(false);
      }
    }, q ? 300 : 0);
    return () => { off = true; clearTimeout(t); };
  }, [q]);

  const money = (n: number | null | undefined) =>
    n === null || n === undefined ? "—" : `GH₵ ${Number(n).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const productName = (c: string) => DEFAULT_LOAN_PRODUCTS.find((p) => p.code === c)?.name || c;
  const statusStyle = (s: string) =>
    s === "CLOSED" ? "bg-emerald-50 text-emerald-700" : s === "IN ARREARS" ? "bg-red-50 text-red-700" : "bg-blue-50 text-blue-700";
  const isTri = (c: string) => c === "TRICYCLE";

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={q} onChange={(e) => setQ(e.target.value)} inputMode="search"
          placeholder="Search tricycle no., loan no., name…"
          className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm"
        />
      </div>
      <div className="text-[11px] text-slate-500">
        {loading ? "Loading…" : `Showing ${rows.length.toLocaleString()} of ${total.toLocaleString()} loans. Tap Download Excel for the full editable ledger, or open GRIMS on a computer.`}
      </div>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm" style={{ WebkitOverflowScrolling: "touch" }}>
        <table className="min-w-full text-xs">
          <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="whitespace-nowrap px-3 py-2">Loan / Tricycle no.</th>
              <th className="whitespace-nowrap px-3 py-2">Client</th>
              <th className="whitespace-nowrap px-3 py-2">Product</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Outstanding</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Arrears</th>
              <th className="whitespace-nowrap px-3 py-2">Status</th>
              <th className="whitespace-nowrap px-3 py-2">Last paid</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(({ loan, computed }) => (
              <tr key={loan.loanNumber} className="align-top">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-700">{loan.loanNumber}</td>
                <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-900">{isTri(loan.productCode) ? "—" : loan.clientName}</td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{productName(loan.productCode)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(computed.outstanding)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-red-700">{(computed.arrears ?? 0) > 0.5 ? money(computed.arrears) : "—"}</td>
                <td className="whitespace-nowrap px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusStyle(computed.status)}`}>{computed.status}</span></td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{computed.lastPaymentDate || "—"}</td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-500">No loans match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

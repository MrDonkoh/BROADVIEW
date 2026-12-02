"use client";

import { useCallback, useEffect, useState } from "react";
import { CloudOff, CloudUpload, Loader2, Wifi } from "lucide-react";
import { getBundle, OFFLINE_EVENT } from "@/lib/client/offline-store";
import { pendingCounts, refreshBundle, syncNow } from "@/lib/client/offline-sync";

/**
 * Runs inside the signed-in portal: keeps this device ready for offline work (downloads the
 * office's clients) and sends anything recorded offline as soon as there is a connection.
 */
export function OfflineSyncAgent() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState({ payments: 0, docs: 0, failed: 0 });
  const [ready, setReady] = useState<{ clients: number; at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refreshState = useCallback(async () => {
    try {
      const b = await getBundle();
      setReady(b ? { clients: b.clients.length, at: b.generatedAt } : null);
      setPending(await pendingCounts(b?.user.uid));
    } catch { /* IndexedDB unavailable (private mode) */ }
  }, []);

  const run = useCallback(async () => {
    if (!navigator.onLine) return;
    setBusy(true);
    try {
      const r = await syncNow();
      if (r.paymentsSynced || r.docsSynced) setNote(`Synced ${r.paymentsSynced} receipt(s) and ${r.docsSynced} document(s).`);
      if (r.needsSignIn) setNote("Sign in again to send items waiting on this device.");
    } finally {
      setBusy(false);
      refreshState();
    }
  }, [refreshState]);

  useEffect(() => {
    setOnline(navigator.onLine);
    refreshState();
    // first visit after sign-in: make sure offline data and the offline desk are ready
    refreshBundle().then(refreshState);
    run();
    navigator.serviceWorker?.controller?.postMessage({ type: "REFRESH_OFFLINE_SHELL" });
    const on = () => { setOnline(true); run(); };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener(OFFLINE_EVENT, refreshState);
    const t = setInterval(run, 3 * 60_000);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener(OFFLINE_EVENT, refreshState);
      clearInterval(t);
    };
  }, [run, refreshState]);

  const waiting = pending.payments + pending.docs;
  return (
    <a
      href="/offline"
      title={note || (ready ? `Offline desk ready: ${ready.clients} clients (updated ${new Date(ready.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })})` : "Preparing offline desk…")}
      className={`hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-semibold transition-all ${
        !online ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100" : waiting ? "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100" : "border-transparent text-[var(--grims-ink-secondary)] hover:bg-black/5 hover:text-[var(--grims-ink)]"
      }`}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : !online ? <CloudOff className="h-3.5 w-3.5" /> : waiting ? <CloudUpload className="h-3.5 w-3.5" /> : <Wifi className="h-3.5 w-3.5" />}
      {!online ? "Offline — open offline desk" : waiting ? `${waiting} waiting to sync` : "Offline desk"}
      {pending.failed > 0 && <span className="rounded bg-red-600 px-1 text-[10px] text-white">{pending.failed} failed</span>}
    </a>
  );
}

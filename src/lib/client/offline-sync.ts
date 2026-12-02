"use client";
import { deleteDoc, getBundle, getDeviceId, kvGet, kvSet, listDocs, listPayments, putDoc, putPayment, saveBundle, type OfflineBundle } from "./offline-store";

export type SyncResult = { paymentsSynced: number; docsSynced: number; failed: number; needsSignIn: boolean; offline: boolean };

/** Downloads the latest clients & balances for this user (call whenever online). */
export async function refreshBundle(): Promise<OfflineBundle | null> {
  try {
    const r = await fetch("/api/offline/bundle", { cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j.ok) return null;
    const { ok: _ok, ...bundle } = j;
    void _ok;
    await saveBundle(bundle as OfflineBundle);
    return bundle as OfflineBundle;
  } catch {
    return null;
  }
}

let running: Promise<SyncResult> | null = null;

/** Sends everything waiting on this device to GRIMS. Safe to call often; retries are never duplicated. */
export function syncNow(): Promise<SyncResult> {
  if (running) return running;
  running = (async () => {
    const res: SyncResult = { paymentsSynced: 0, docsSynced: 0, failed: 0, needsSignIn: false, offline: false };
    if (typeof navigator !== "undefined" && !navigator.onLine) { res.offline = true; return res; }
    const bundle = await getBundle();
    const uid = bundle?.user.uid;
    const pays = (await listPayments()).filter((p) => p.status === "pending" && (!uid || p.uid === uid)).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    for (const p of pays) {
      try {
        const r = await fetch("/api/offline/payment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(p),
        });
        if (r.status === 401 || r.status === 403) { res.needsSignIn = true; break; }
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          await putPayment({ ...p, status: "synced", finalReceiptNumber: j.receiptNumber, syncedAt: new Date().toISOString(), error: j.unidentified ? "Loan no longer exists — kept as an unidentified payment for Accounts." : null });
          res.paymentsSynced++;
        } else if (r.status >= 400 && r.status < 500) {
          await putPayment({ ...p, status: "failed", error: j.message || "Rejected by GRIMS." });
          res.failed++;
        } else break; // server problem — try again later
      } catch { res.offline = true; break; }
    }
    if (!res.offline && !res.needsSignIn) {
      const docs = (await listDocs()).filter((d) => d.status === "pending" && (!uid || d.uid === uid));
      for (const d of docs) {
        try {
          const r = await fetch("/api/offline/document", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              uploadId: d.uploadId, title: d.title, category: d.category, description: d.description, fileName: d.fileName,
              fileType: d.fileType, fileContentBase64: d.base64, capturedAt: d.capturedAt,
              clientReference: d.clientName ? `${d.clientName}${d.loanNumber ? ` (${d.loanNumber})` : ""}` : null, loanReference: d.loanNumber,
            }),
          });
          if (r.status === 401) { res.needsSignIn = true; break; }
          const j = await r.json().catch(() => ({}));
          if (r.ok && j.ok) {
            // the file is now in the vault — keep a small record, drop the copy on this device
            await putDoc({ ...d, base64: "", status: "synced", documentId: j.documentId, syncedAt: new Date().toISOString(), error: j.quarantined ? "Held in quarantine for a security check." : null });
            res.docsSynced++;
          } else if (r.status >= 400 && r.status < 500) {
            await putDoc({ ...d, status: "failed", error: j.message || "Rejected by GRIMS." });
            res.failed++;
          } else break;
        } catch { res.offline = true; break; }
      }
      // tidy: forget synced items after 30 days
      const cutoff = Date.now() - 30 * 86_400_000;
      for (const d of await listDocs()) if (d.status === "synced" && d.syncedAt && new Date(d.syncedAt).getTime() < cutoff) await deleteDoc(d.uploadId);
    }
    if (!res.offline && !res.needsSignIn) {
      await kvSet("lastSyncAt", new Date().toISOString());
      await refreshBundle();
      await checkIn();
    }
    return res;
  })().finally(() => { running = null; });
  return running;
}

export async function pendingCounts(uid?: string) {
  const [p, d] = await Promise.all([listPayments(), listDocs()]);
  const mine = <T extends { uid: string }>(x: T) => !uid || x.uid === uid;
  return {
    payments: p.filter((x) => x.status === "pending" && mine(x)).length,
    docs: d.filter((x) => x.status === "pending" && mine(x)).length,
    failed: p.filter((x) => x.status === "failed" && mine(x)).length + d.filter((x) => x.status === "failed" && mine(x)).length,
  };
}


/** Tells GRIMS what this device is still holding, so administrators can spot devices that haven't synced. */
export async function checkIn() {
  try {
    const b = await getBundle();
    if (!b) return;
    const c = await pendingCounts(b.user.uid);
    await fetch("/api/offline/checkin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: await getDeviceId(), pendingPayments: c.payments, pendingDocs: c.docs, failed: c.failed,
        lastSyncAt: (await kvGet<string>("lastSyncAt")) || null, bundleAt: b.generatedAt,
      }),
    });
  } catch { /* offline — try next time */ }
}

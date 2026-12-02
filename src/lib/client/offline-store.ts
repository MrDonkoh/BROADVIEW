"use client";
/**
 * GRIMS offline storage (IndexedDB, on this device only).
 *  - bundle:<uid>  clients & balances for the signed-in user's offices (refreshed whenever online)
 *  - payments      receipts issued offline, waiting to sync
 *  - docs          documents captured offline, waiting to sync
 */

export type OfflineClient = {
  loanNumber: string; clientName: string; productCode: string; officeId: string | null;
  contactPerson: string | null; phone: string | null; location: string | null; gpsAddress: string | null;
  gpsLat: number | null; gpsLng: number | null; municipalDistrict: string | null; creditOfficer: string | null;
  outstanding: number; arrears: number | null; instalment: number | null; status: string; lastPaymentDate: string | null;
};
export type OfflineAnnouncement = {
  id: string; title: string; body: string; priority: "NORMAL" | "URGENT"; pinned: boolean;
  createdByName: string; createdByRole: string; createdAt: string; audienceLabel: string;
};
export type OfflineBundle = {
  generatedAt: string;
  user: { uid: string; fullName: string; role: string; position: string | null; officeId: string; officeName: string };
  canRecordPayments: boolean;
  savedSignature: string | null;
  clients: OfflineClient[];
  announcements?: OfflineAnnouncement[];
};
export type QueueStatus = "pending" | "synced" | "failed";
export type OfflinePayment = {
  offlineId: string; uid: string; deviceId: string; receiptNumber: string; recordedAt: string;
  loanNumber: string; clientName: string; amount: number; method: "CASH" | "MOMO"; reference: string; notes: string;
  gpsLat: number | null; gpsLng: number | null; officerSignature: string; officerName: string; officerRole: string;
  balanceBefore: number; status: QueueStatus; error?: string | null; finalReceiptNumber?: string | null; syncedAt?: string | null;
};
export type OfflineDoc = {
  uploadId: string; uid: string; capturedAt: string; title: string; category: string; description: string;
  fileName: string; fileType: string; sizeBytes: number; base64: string; loanNumber: string | null; clientName: string | null;
  status: QueueStatus; error?: string | null; documentId?: string | null; syncedAt?: string | null;
};

const DB_NAME = "grims-offline";
const VERSION = 1;
export const BUNDLE_MAX_AGE_DAYS = 7;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      if (!db.objectStoreNames.contains("payments")) db.createObjectStore("payments", { keyPath: "offlineId" });
      if (!db.objectStoreNames.contains("docs")) db.createObjectStore("docs", { keyPath: "uploadId" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => { resolve((r ? (r as IDBRequest).result : undefined) as T); db.close(); };
    t.onerror = () => { reject(t.error); db.close(); };
  });
}

export const kvGet = <T,>(key: string) => tx<T | undefined>("kv", "readonly", (s) => s.get(key));
export const kvSet = (key: string, value: unknown) => tx<void>("kv", "readwrite", (s) => { s.put(value, key); });
export const kvDel = (key: string) => tx<void>("kv", "readwrite", (s) => { s.delete(key); });

export async function getDeviceId(): Promise<string> {
  let id = await kvGet<string>("deviceId");
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(3))).map((b) => b.toString(36).padStart(2, "0")).join("").toUpperCase().slice(0, 4);
    await kvSet("deviceId", id);
  }
  return id;
}
export async function nextOfflineReceiptNumber(): Promise<string> {
  const dev = await getDeviceId();
  const seq = ((await kvGet<number>("receiptSeq")) || 0) + 1;
  await kvSet("receiptSeq", seq);
  return `GAR-TR-${new Date().getFullYear()}-OFF-${dev}-${String(seq).padStart(4, "0")}`;
}

export const saveBundle = async (b: OfflineBundle) => { await kvSet(`bundle:${b.user.uid}`, b); await kvSet("lastUid", b.user.uid); notify(); };
export const getBundle = async (uid?: string) => {
  const id = uid || (await kvGet<string>("lastUid"));
  return id ? kvGet<OfflineBundle>(`bundle:${id}`) : undefined;
};
/** On sign-out: remove client data from the device (pending items are kept so no money is lost). */
export async function forgetClientData() {
  const uid = await kvGet<string>("lastUid");
  if (uid) await kvDel(`bundle:${uid}`);
  await kvDel("lastUid");
  notify();
}
export const isBundleStale = (b?: OfflineBundle) => !b || Date.now() - new Date(b.generatedAt).getTime() > BUNDLE_MAX_AGE_DAYS * 86_400_000;

export const putPayment = async (p: OfflinePayment) => { await tx<void>("payments", "readwrite", (s) => { s.put(p); }); notify(); };
export const listPayments = () => tx<OfflinePayment[]>("payments", "readonly", (s) => s.getAll());
export const deletePayment = async (id: string) => { await tx<void>("payments", "readwrite", (s) => { s.delete(id); }); notify(); };
export const putDoc = async (d: OfflineDoc) => { await tx<void>("docs", "readwrite", (s) => { s.put(d); }); notify(); };
export const listDocs = () => tx<OfflineDoc[]>("docs", "readonly", (s) => s.getAll());
export const deleteDoc = async (id: string) => { await tx<void>("docs", "readwrite", (s) => { s.delete(id); }); notify(); };

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(6))).map((b) => b.toString(16).padStart(2, "0")).join("")}`;

export const OFFLINE_EVENT = "grims-offline-changed";
function notify() { if (typeof window !== "undefined") window.dispatchEvent(new Event(OFFLINE_EVENT)); }

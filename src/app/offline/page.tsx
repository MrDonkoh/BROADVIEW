"use client";

import { OfflineDesk } from "@/components/offline/OfflineDesk";

/** Offline desk: works without internet (clients, receipts, document capture), syncs when back online. */
export default function OfflinePage() {
  return <OfflineDesk />;
}

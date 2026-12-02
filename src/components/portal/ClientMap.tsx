"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { mapsEmbedUrl } from "@/lib/shared/ledger";

type Provider = "osm" | "google";
const KEY = "grims.mapProvider";

function parseLatLng(s?: string | null): [number, number] | null {
  const m = String(s || "").match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const geoCache = new Map<string, [number, number] | null>();

/**
 * Client location map. Uses OpenStreetMap by default (works on networks where the embedded
 * Google map is blocked); staff can switch to the Google map, and the choice is remembered.
 */
export function ClientMap({ query, lat, lng, gpsAddress, municipality }: { query: string; lat?: number | null; lng?: number | null; gpsAddress?: string | null; municipality?: string | null }) {
  const [provider, setProvider] = useState<Provider>("osm");
  const [coords, setCoords] = useState<[number, number] | null>(null);
  const [state, setState] = useState<"idle" | "finding" | "found" | "notfound">("idle");

  useEffect(() => {
    try { const v = localStorage.getItem(KEY); if (v === "osm" || v === "google") setProvider(v); } catch { /* ignore */ }
  }, []);
  const choose = (p: Provider) => { setProvider(p); try { localStorage.setItem(KEY, p); } catch { /* ignore */ } };

  useEffect(() => {
    let cancelled = false;
    const direct = lat != null && lng != null ? ([lat, lng] as [number, number]) : parseLatLng(gpsAddress);
    if (direct) { setCoords(direct); setState("found"); return; }
    if (provider !== "osm") return;
    const attempts = [query, [gpsAddress, municipality].filter(Boolean).join(", "), municipality || ""].map((x) => x.trim()).filter(Boolean);
    (async () => {
      setState("finding");
      for (const a of attempts) {
        if (geoCache.has(a)) { const c = geoCache.get(a)!; if (c) { if (!cancelled) { setCoords(c); setState("found"); } return; } continue; }
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=gh&q=${encodeURIComponent(a)}`, { headers: { Accept: "application/json" } });
          const j = (await r.json()) as Array<{ lat: string; lon: string }>;
          const c: [number, number] | null = j[0] ? [Number(j[0].lat), Number(j[0].lon)] : null;
          geoCache.set(a, c);
          if (c) { if (!cancelled) { setCoords(c); setState("found"); } return; }
        } catch { /* try next */ }
      }
      if (!cancelled) { setCoords(null); setState("notfound"); }
    })();
    return () => { cancelled = true; };
  }, [query, lat, lng, gpsAddress, municipality, provider]);

  const d = 0.006;
  const osmSrc = coords
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${coords[1] - d},${coords[0] - d},${coords[1] + d},${coords[0] + d}&layer=mapnik&marker=${coords[0]},${coords[1]}`
    : null;
  const googleQuery = coords && lat != null ? `${coords[0]},${coords[1]}` : query;

  return (
    <div>
      <div className="mb-2 flex items-center gap-1 text-xs">
        <span className="mr-1 text-slate-500">Map:</span>
        {(["osm", "google"] as const).map((p) => (
          <button key={p} type="button" onClick={() => choose(p)} className={`rounded-full border px-3 py-1 font-semibold ${provider === p ? "border-[#0A192F] bg-[#0A192F] text-white" : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"}`}>
            {p === "osm" ? "Standard" : "Google"}
          </button>
        ))}
      </div>
      <div className="relative h-[360px] w-full overflow-hidden rounded border border-slate-200 bg-slate-50">
        {provider === "google" ? (
          <iframe title="Client location (Google)" src={mapsEmbedUrl(googleQuery)} className="h-full w-full" loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen />
        ) : osmSrc ? (
          <iframe title="Client location" src={osmSrc} className="h-full w-full" loading="lazy" />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center text-xs text-slate-600">
            {state === "finding" ? (
              <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Finding the address on the map…</span>
            ) : (
              <span>This address could not be placed on the map. Use <b>Get Directions</b> or the link below — or save the GPS location when you visit the client.</span>
            )}
          </div>
        )}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        {provider === "osm" && coords && lat == null && !parseLatLng(gpsAddress) ? "Approximate position from the written address. " : ""}
        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(googleQuery)}`} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 hover:underline">
          Open in Google Maps
        </a>
      </p>
    </div>
  );
}

"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, Maximize2, Pause, Play, Trash2, Upload, X, ShieldCheck } from "lucide-react";

export type GalleryPhoto = { id: string; caption: string; src: string; seed?: boolean; addedBy?: string | null };

/** Resize in the browser so phone photos upload quickly and never exceed the 8 MB server limit. */
async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}

export function GallerySection({ initial, isAdmin, compact = false }: { initial: GalleryPhoto[]; isAdmin: boolean; compact?: boolean }) {
  const [items, setItems] = useState<GalleryPhoto[]>(initial);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [lightbox, setLightbox] = useState(false);
  const [confirmDel, setConfirmDel] = useState<GalleryPhoto | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const touch = useRef<number | null>(null);
  const n = items.length;

  const go = useCallback((d: number) => setIdx((i) => (n ? (i + d + n) % n : 0)), [n]);
  useEffect(() => { if (idx >= n && n > 0) setIdx(0); }, [n, idx]);
  useEffect(() => {
    if (!playing || n < 2 || lightbox) return;
    const t = setInterval(() => go(1), 5200);
    return () => clearInterval(t);
  }, [playing, n, go, lightbox]);
  useEffect(() => {
    if (!lightbox) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setLightbox(false); if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [lightbox, go]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 5000); return () => clearTimeout(t); }, [note]);

  const pick = async (f: File | null) => {
    setNote(null);
    if (!f) { setFile(null); setPreview(null); return; }
    const small = await shrink(f);
    setFile(small);
    setPreview(URL.createObjectURL(small));
  };

  const upload = async () => {
    if (!file) return;
    setBusy(true); setNote(null);
    try {
      const fd = new FormData(); fd.append("file", file); fd.append("caption", caption);
      const r = await fetch("/api/gallery", { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.message || "Upload failed.");
      setItems(j.items); setIdx(j.items.length - 1);
      setFile(null); setPreview(null); setCaption("");
      setNote({ ok: true, text: "Picture added. It is now live on the homepage." });
    } catch (e) { setNote({ ok: false, text: e instanceof Error ? e.message : "Upload failed." }); }
    finally { setBusy(false); }
  };

  const remove = async (p: GalleryPhoto) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/gallery?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.message || "Could not remove it.");
      setItems(j.items); setConfirmDel(null);
      setNote({ ok: true, text: "Picture removed from the gallery." });
    } catch (e) { setNote({ ok: false, text: e instanceof Error ? e.message : "Could not remove it." }); }
    finally { setBusy(false); }
  };

  const cur = items[idx];

  return (
    <div id="gallery" className="scroll-mt-28">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="grims-eyebrow">Gallery</div>
          <h2 className="grims-display mt-3 text-[clamp(34px,6vw,76px)]">The people behind<br />every loan.</h2>
        </div>
        <p className="max-w-sm text-[15px] leading-relaxed text-[var(--grims-ink-secondary)]">Officers, colleagues and the communities they serve: the real faces behind every loan.</p>
      </div>

      {n === 0 ? (
        <div className="mt-10 rounded-[32px] border border-dashed border-black/20 bg-white/60 p-16 text-center text-[var(--grims-ink-secondary)]">No pictures yet.{isAdmin ? " Add the first one below." : ""}</div>
      ) : (
        <>
          <div className="relative mt-10 overflow-hidden rounded-[32px] bg-[#0B1626] shadow-[0_40px_90px_-40px_rgba(40,30,10,0.6)]"
            onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => { if (touch.current == null) return; const d = e.changedTouches[0].clientX - touch.current; if (Math.abs(d) > 50) go(d < 0 ? 1 : -1); touch.current = null; }}>
            <div className={`relative ${compact ? "aspect-[16/10] md:aspect-[16/8]" : "aspect-[4/5] sm:aspect-[16/10] md:aspect-[16/9]"}`}>
              {items.map((p, i) => (
                <React.Fragment key={p.id}>
                  {/* blurred fill so portrait photos still feel full-bleed */}
                  <img src={p.src} alt="" aria-hidden className={`absolute inset-0 h-full w-full scale-110 object-cover blur-2xl transition-opacity duration-[900ms] ${i === idx ? "opacity-60" : "opacity-0"}`} />
                  <img src={p.src} alt={p.caption} loading={i === 0 ? "eager" : "lazy"}
                    className={`absolute inset-0 h-full w-full object-contain transition-all duration-[900ms] ${i === idx ? "opacity-100 scale-100" : "opacity-0 scale-[1.03]"}`} />
                </React.Fragment>
              ))}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/75 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-4 p-5 sm:p-8">
                <div key={cur?.id} className="grims-rise max-w-xl text-white">
                  <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#F1D58E]">{String(idx + 1).padStart(2, "0")} / {String(n).padStart(2, "0")}</div>
                  <div className="mt-2 text-[clamp(22px,3.2vw,40px)] font-black leading-[1.05] tracking-[-0.03em]">{cur?.caption}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause slideshow" : "Play slideshow"} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[var(--grims-ink)] transition hover:bg-white">{playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}</button>
                  <button type="button" onClick={() => go(-1)} aria-label="Previous" className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[var(--grims-ink)] transition hover:bg-white"><ChevronLeft className="h-5 w-5" /></button>
                  <button type="button" onClick={() => go(1)} aria-label="Next" className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[var(--grims-ink)] transition hover:bg-white"><ChevronRight className="h-5 w-5" /></button>
                  <button type="button" onClick={() => setLightbox(true)} aria-label="Open full screen" className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--grims-navy)] text-white transition hover:bg-[var(--grims-navy-light)]"><Maximize2 className="h-4 w-4" /></button>
                </div>
              </div>
              {playing && n > 1 && <div key={`${cur?.id}-bar`} className="absolute inset-x-0 top-0 h-1 origin-left bg-[#F1D58E]/90" style={{ animation: "grimsGrowX 5.2s linear both" }} />}
            </div>
          </div>

          {/* thumbnails */}
          <div className="grims-noscroll mt-4 flex gap-3 overflow-x-auto pb-2">
            {items.map((p, i) => (
              <div key={p.id} className="group relative shrink-0">
                <button type="button" onClick={() => setIdx(i)} aria-label={p.caption}
                  className={`block h-20 w-28 overflow-hidden rounded-2xl ring-2 transition sm:h-24 sm:w-36 ${i === idx ? "ring-[var(--grims-navy)] scale-100" : "ring-transparent opacity-70 hover:opacity-100"}`}>
                  <img src={p.src} alt="" loading="lazy" className="h-full w-full object-cover" />
                </button>
                {isAdmin && (
                  <button type="button" onClick={() => setConfirmDel(p)} aria-label={`Delete ${p.caption}`}
                    className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition hover:scale-110"><Trash2 className="h-3.5 w-3.5" /></button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {/* System Administrator tools */}
      {isAdmin && (
        <div className="mt-8 rounded-[28px] border border-white/80 bg-white/75 p-5 shadow-[var(--shadow-md)] backdrop-blur-xl sm:p-7">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--grims-gold)]"><ShieldCheck className="h-4 w-4" /> System Administrator · manage gallery</div>
          <div className="mt-4 grid gap-5 md:grid-cols-[220px_1fr]">
            <label className="group relative flex aspect-[4/3] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-black/20 bg-[var(--grims-bg-subtle)] text-center transition hover:border-[var(--grims-navy)]">
              {preview ? <img src={preview} alt="Preview" className="absolute inset-0 h-full w-full object-cover" /> : (
                <><ImagePlus className="h-8 w-8 text-[var(--grims-gold)] transition group-hover:scale-110" /><span className="mt-2 px-3 text-[13px] font-bold">Choose a picture</span><span className="mt-0.5 text-[11px] text-[var(--grims-ink-tertiary)]">JPG, PNG or WebP</span></>
              )}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0] || null)} />
            </label>
            <div className="flex flex-col justify-between gap-4">
              <div>
                <label className="grims-label" htmlFor="gal-cap">Caption (shown on the slideshow)</label>
                <input id="gal-cap" value={caption} maxLength={120} onChange={(e) => setCaption(e.target.value)} placeholder="e.g. Madina office team at the 20th anniversary walk"
                  className="mt-2 w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#B8974B]/30" />
                <p className="mt-2 text-xs text-[var(--grims-ink-tertiary)]">Pictures are resized automatically. Only add photos of people who are happy to be shown publicly. Hover a thumbnail above and press the red bin to remove a picture.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={!file || busy} onClick={upload} className="grims-btn-primary disabled:opacity-50"><Upload className="h-4 w-4" />{busy ? "Working…" : "Add to gallery"}</button>
                {file && <button type="button" onClick={() => pick(null)} className="text-sm font-semibold text-[var(--grims-ink-secondary)] hover:underline">Clear</button>}
                {note && <span className={`text-sm font-semibold ${note.ok ? "text-emerald-700" : "text-red-600"}`}>{note.text}</span>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-screen viewer */}
      {lightbox && cur && (
        <div className="fixed inset-0 z-[90] flex flex-col bg-black/95" onClick={() => setLightbox(false)}>
          <div className="flex items-center justify-between p-4 text-white">
            <div className="text-sm font-bold">{cur.caption}</div>
            <button type="button" onClick={() => setLightbox(false)} aria-label="Close" className="rounded-full bg-white/15 p-2.5 hover:bg-white/25"><X className="h-5 w-5" /></button>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-6" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => go(-1)} aria-label="Previous" className="absolute left-3 z-10 rounded-full bg-white/15 p-3 text-white hover:bg-white/25"><ChevronLeft className="h-6 w-6" /></button>
            <img key={cur.id} src={cur.src} alt={cur.caption} className="grims-pop max-h-full max-w-full rounded-xl object-contain" />
            <button type="button" onClick={() => go(1)} aria-label="Next" className="absolute right-3 z-10 rounded-full bg-white/15 p-3 text-white hover:bg-white/25"><ChevronRight className="h-6 w-6" /></button>
          </div>
        </div>
      )}

      {/* Delete confirmation pop-up */}
      {confirmDel && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[rgba(20,16,8,0.5)] p-4 backdrop-blur-sm" onClick={() => !busy && setConfirmDel(null)}>
          <div className="grims-pop w-full max-w-sm overflow-hidden rounded-3xl bg-[#F7F4EC] shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <img src={confirmDel.src} alt="" className="h-44 w-full object-cover" />
            <div className="p-6">
              <h3 className="text-xl font-black tracking-tight">Remove this picture?</h3>
              <p className="mt-1.5 text-sm text-[var(--grims-ink-secondary)]">&ldquo;{confirmDel.caption}&rdquo; will disappear from the homepage slideshow straight away. This is recorded in the audit log.</p>
              <div className="mt-5 flex gap-3">
                <button type="button" disabled={busy} onClick={() => setConfirmDel(null)} className="grims-btn-ghost flex-1">Keep it</button>
                <button type="button" disabled={busy} onClick={() => remove(confirmDel)} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-[13px] font-bold text-white transition hover:bg-red-700 disabled:opacity-60"><Trash2 className="h-4 w-4" />{busy ? "Removing…" : "Remove"}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Endless sideways strip of every photo — a second, calmer slideshow for the homepage. */
export function PhotoMarquee({ photos }: { photos: GalleryPhoto[] }) {
  if (photos.length < 3) return null;
  const row = [...photos, ...photos];
  return (
    <div className="relative overflow-hidden py-4" aria-hidden>
      <div className="grims-marquee flex w-max gap-4">
        {row.map((p, i) => (
          <div key={`${p.id}-${i}`} className="h-44 w-64 shrink-0 overflow-hidden rounded-3xl sm:h-56 sm:w-80">
            <img src={p.src} alt="" loading="lazy" className="h-full w-full object-cover transition duration-700 hover:scale-110" />
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[#F4F1EA] to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-[#F4F1EA] to-transparent" />
    </div>
  );
}

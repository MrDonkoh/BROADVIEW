"use client";

/** Public homepage — editorial, photo-led, Nike-store-inspired. Shown at `/` (and `/?home=1` for signed-in staff). */
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CloudOff, ShieldCheck } from "lucide-react";
import { Reveal } from "@/components/ui/motion";
import { PublicFooter, PublicHeader } from "./PublicChrome";
import { GallerySection, PhotoMarquee, type GalleryPhoto } from "./GallerySection";
import { MissionVision, ValuesGrid } from "./Sections";
import { Showcase } from "./Showcase";
import { PLATFORM } from "@/lib/shared/platform-content";

export function LandingPage({ photos, isAdmin, signedIn }: { photos: GalleryPhoto[]; isAdmin: boolean; signedIn: boolean }) {
  const hero = photos.slice(0, 4).map((p) => p.src);
  const [h, setH] = useState(0);
  useEffect(() => { if (hero.length === 0) return; const t = setInterval(() => setH((i) => (i + 1) % hero.length), 5500); return () => clearInterval(t); }, [hero.length]);

  return (
    <div className="grims-app relative min-h-screen overflow-x-hidden">
      <div aria-hidden className="grims-aurora" />
      <PublicHeader signedIn={signedIn} active="/" />

      <main className="relative z-10">
        {/* ═══ Hero ═══ */}
        <section className="mx-auto grid max-w-[1360px] items-center gap-10 px-5 pb-16 pt-32 lg:grid-cols-[1.05fr_1fr] lg:pb-24 lg:pt-40">
          <div>
            <Reveal><span className="grims-pill"><span className="grims-live-dot" /> Built for lending organisations in Ghana</span></Reveal>
            <Reveal delay={80}>
              <h1 className="grims-display mt-6 text-[clamp(44px,6.4vw,100px)] text-[var(--grims-ink)]">
                Small loans.<br />Big futures<span className="text-[var(--grims-gold)]">.</span>
              </h1>
            </Reveal>
            <Reveal delay={160}>
              <p className="mt-7 max-w-xl text-[clamp(16px,1.6vw,20px)] leading-relaxed text-[var(--grims-ink-secondary)]">
                BROADVIEW gives your organisation its own secure workspace for clients, loans, repayments and oversight — provisioned automatically, so every branch is up and running in minutes.
              </p>
            </Reveal>
            <Reveal delay={240}>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link href={signedIn ? "/dashboard" : "/login"} className="grims-btn-primary !px-8 !py-4 !text-[15px]">{signedIn ? "Open dashboard" : "Sign in"} <ArrowRight className="h-4 w-4" /></Link>
                <Link href="/about" className="grims-btn-ghost !px-8 !py-4 !text-[15px]">About BROADVIEW</Link>
              </div>
            </Reveal>
          </div>

          <Reveal delay={120} className="relative">
            <div className="relative aspect-[4/5] overflow-hidden rounded-[40px] bg-[#0B1626] shadow-[0_50px_100px_-40px_rgba(40,30,10,0.65)] sm:aspect-[5/5] lg:aspect-[4/5]">
              {hero.map((p, i) => (
                <img key={p} src={p} alt="Clients and staff on BROADVIEW" className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-[1400ms] ${i === h ? "opacity-100 grims-ken" : "opacity-0"}`} />
              ))}
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
              <div className="absolute bottom-5 left-5 flex gap-1.5">
                {hero.map((_, i) => <span key={i} className={`h-1.5 rounded-full transition-all ${i === h ? "w-8 bg-white" : "w-3 bg-white/50"}`} />)}
              </div>
            </div>
            <div className="grims-glass grims-float absolute -left-4 top-10 hidden items-center gap-3 rounded-2xl p-3 pr-5 sm:flex">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--grims-navy)] text-white"><ShieldCheck className="h-5 w-5" /></span>
              <span className="leading-tight"><span className="block text-[13px] font-extrabold">Audited at every step</span><span className="block text-[11px] text-[var(--grims-ink-secondary)]">Every action is recorded</span></span>
            </div>
            <div className="grims-glass grims-float absolute -right-3 bottom-24 hidden items-center gap-3 rounded-2xl p-3 pr-5 [animation-delay:1.2s] sm:flex">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--grims-gold-muted)] text-[var(--grims-gold)]"><CloudOff className="h-5 w-5" /></span>
              <span className="leading-tight"><span className="block text-[13px] font-extrabold">Works offline</span><span className="block text-[11px] text-[var(--grims-ink-secondary)]">Syncs when you are back</span></span>
            </div>
          </Reveal>
        </section>

        {/* ═══ Values ticker ═══ */}
        <div className="border-y border-black/10 bg-white/50 py-5 backdrop-blur" aria-hidden>
          <div className="grims-marquee flex w-max items-center gap-10 whitespace-nowrap text-[clamp(20px,3vw,34px)] font-black tracking-[-0.03em]">
            {[...PLATFORM.values, ...PLATFORM.values, ...PLATFORM.values, ...PLATFORM.values].map((v, i) => (
              <span key={i} className="flex items-center gap-10">{v.name}<span className="text-[var(--grims-gold)]">✦</span></span>
            ))}
          </div>
        </div>

        {/* ═══ Mission & vision ═══ */}
        <section className="mx-auto max-w-[1360px] px-5 pt-24"><MissionVision /></section>
        <section className="mx-auto max-w-[1360px] px-5 pt-14"><ValuesGrid /></section>

        {/* ═══ Gallery ═══ */}
        <section className="mx-auto max-w-[1360px] px-5 pt-28"><GallerySection initial={photos} isAdmin={isAdmin} /></section>
        <div className="mt-10"><PhotoMarquee photos={photos} /></div>

        {/* ═══ What BROADVIEW does ═══ */}
        <section id="what" className="mx-auto max-w-[1360px] scroll-mt-28 px-5 pt-24">
          <Reveal>
            <div className="grims-eyebrow">The platform</div>
            <h2 className="grims-display mt-3 max-w-4xl text-[clamp(34px,6vw,76px)]">Everything your branches need, in one place.</h2>
          </Reveal>
          <div className="mt-10"><Showcase /></div>
        </section>

        {/* ═══ CTA ═══ */}
        <section className="mx-auto max-w-[1360px] px-5 pt-24">
          <Reveal>
            <div className="relative overflow-hidden rounded-[40px] bg-[var(--grims-navy)] px-8 py-16 text-center text-white sm:py-24">
              <div aria-hidden className="absolute -left-20 top-0 h-72 w-72 rounded-full bg-[#B8974B]/30 blur-3xl" />
              <div aria-hidden className="absolute -right-20 bottom-0 h-72 w-72 rounded-full bg-[#78805C]/40 blur-3xl" />
              <h2 className="grims-display relative mx-auto max-w-3xl text-[clamp(36px,6.5vw,88px)]">Ready to get to work?</h2>
              <p className="relative mx-auto mt-5 max-w-lg text-[16px] text-white/70">Sign in with the username given to you by the Regional System Administrator.</p>
              <Link href={signedIn ? "/dashboard" : "/login"} className="relative mt-9 inline-flex items-center gap-2 rounded-full bg-white px-9 py-4 text-[15px] font-bold text-[var(--grims-ink)] transition hover:-translate-y-0.5 hover:shadow-2xl">{signedIn ? "Open dashboard" : "Sign in"} <ArrowRight className="h-4 w-4" /></Link>
            </div>
          </Reveal>
        </section>
      </main>
      <PublicFooter signedIn={signedIn} />
    </div>
  );
}

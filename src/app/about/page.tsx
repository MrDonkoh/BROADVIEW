import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { listGallery } from "@/lib/server/gallery";
import { PublicFooter, PublicHeader } from "@/components/landing/PublicChrome";
import { GallerySection } from "@/components/landing/GallerySection";
import { MissionVision, ValuesGrid, Objectives } from "@/components/landing/Sections";
import { Reveal } from "@/components/ui/motion";
import { PLATFORM } from "@/lib/shared/platform-content";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "About us — BROADVIEW" };

export default async function AboutPage() {
  const user = await getServerSessionUser();
  const photos = listGallery().map((p) => ({ id: p.id, caption: p.caption, src: p.src, seed: p.seed, addedBy: p.addedBy }));
  return (
    <div className="grims-app relative min-h-screen overflow-x-hidden">
      <div aria-hidden className="grims-aurora" />
      <PublicHeader signedIn={!!user} active="/about" />
      <main className="relative z-10">
        <section className="mx-auto max-w-[1360px] px-5 pb-10 pt-36 lg:pt-44">
          <Reveal><div className="grims-eyebrow">About us</div></Reveal>
          <Reveal delay={80}>
            <h1 className="grims-display mt-4 max-w-5xl text-[clamp(44px,8vw,120px)]">Serving Ghana&apos;s small businesses since {PLATFORM.founded}<span className="text-[var(--grims-gold)]">.</span></h1>
          </Reveal>
          <Reveal delay={160}>
            <p className="mt-7 max-w-2xl text-[clamp(16px,1.6vw,20px)] leading-relaxed text-[var(--grims-ink-secondary)]">
              {PLATFORM.fullName} gives microfinance and small-loans organisations in Ghana fast, accessible tooling to run their business. Head office and every branch work from one secure platform for clients, loans, repayments, documents and oversight.
            </p>
          </Reveal>
        </section>

        <section className="mx-auto max-w-[1360px] px-5 pt-20"><MissionVision /></section>
        <section className="mx-auto max-w-[1360px] px-5 pt-14"><ValuesGrid /></section>
        <section className="mx-auto max-w-[1360px] px-5 pt-24"><Objectives /></section>

        <section className="mx-auto max-w-[1360px] px-5 pt-24">
          <Reveal>
            <div className="grid gap-8 rounded-[36px] border border-white/80 bg-white/75 p-8 shadow-[var(--shadow-lg)] backdrop-blur-xl sm:p-12 lg:grid-cols-[1fr_1.2fr]">
              <div>
                <div className="grims-eyebrow">About BROADVIEW</div>
                <h2 className="grims-display mt-3 text-[clamp(30px,4.5vw,56px)]">One platform for your whole organisation.</h2>
              </div>
              <div className="space-y-4 text-[16px] leading-relaxed text-[var(--grims-ink-secondary)]">
                <p>BROADVIEW gives every lending organisation its own isolated workspace. Officers register clients, book loans, record repayments and issue receipts, while managers see portfolio health and recovery across every branch in real time.</p>
                <p>Documents live in a secure vault with an approval trail, field officers can keep working offline, and every action is written to an audit log, because client funds deserve a record you can trust.</p>
                <Link href="/login" className="grims-btn-primary mt-2 inline-flex">Staff sign in <ArrowRight className="h-4 w-4" /></Link>
              </div>
            </div>
          </Reveal>
        </section>

        <section className="mx-auto max-w-[1360px] px-5 pt-28"><GallerySection initial={photos} isAdmin={user?.role === "SYSTEM_ADMIN"} compact /></section>
      </main>
      <PublicFooter signedIn={!!user} />
    </div>
  );
}

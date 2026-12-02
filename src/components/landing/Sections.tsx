"use client";
import React from "react";
import { Target, Eye, HeartHandshake, Scale, Users, Award, Handshake, Landmark } from "lucide-react";
import { Reveal } from "@/components/ui/motion";
import { PLATFORM } from "@/lib/shared/platform-content";

const VALUE_ICONS = [Scale, Landmark, Users, Award, Handshake];

export function MissionVision() {
  return (
    <div id="mission" className="scroll-mt-28">
      <Reveal>
        <div className="grims-eyebrow">Who we are</div>
        <h2 className="grims-display mt-3 max-w-4xl text-[clamp(34px,6vw,76px)]">Credit that is fast, easy and within reach.</h2>
      </Reveal>
      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        <Reveal delay={60}>
          <article className="group relative h-full overflow-hidden rounded-[32px] bg-[var(--grims-navy)] p-8 text-white shadow-[0_40px_80px_-40px_rgba(15,42,74,0.8)] sm:p-11">
            <div aria-hidden className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-[#B8974B]/25 blur-3xl transition duration-700 group-hover:scale-125" />
            <span className="relative inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/12"><Target className="h-6 w-6 text-[#F1D58E]" /></span>
            <div className="relative mt-6 text-[11px] font-bold uppercase tracking-[0.22em] text-[#F1D58E]">Our mission</div>
            <p className="relative mt-4 text-[clamp(20px,2.3vw,30px)] font-bold leading-[1.25] tracking-[-0.02em]">{PLATFORM.mission}</p>
          </article>
        </Reveal>
        <Reveal delay={140}>
          <article className="group relative h-full overflow-hidden rounded-[32px] border border-white/80 bg-white/80 p-8 shadow-[var(--shadow-lg)] backdrop-blur-xl sm:p-11">
            <div aria-hidden className="absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-[#78805C]/25 blur-3xl transition duration-700 group-hover:scale-125" />
            <span className="relative inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--grims-gold-muted)]"><Eye className="h-6 w-6 text-[var(--grims-gold)]" /></span>
            <div className="relative mt-6 text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--grims-gold)]">Our vision</div>
            <p className="relative mt-4 text-[clamp(20px,2.3vw,30px)] font-bold leading-[1.25] tracking-[-0.02em] text-[var(--grims-ink)]">{PLATFORM.vision}</p>
          </article>
        </Reveal>
      </div>
    </div>
  );
}

export function ValuesGrid() {
  return (
    <div>
      <Reveal><div className="grims-eyebrow flex items-center gap-2"><HeartHandshake className="h-4 w-4" /> Core values</div></Reveal>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {PLATFORM.values.map((v, i) => {
          const Icon = VALUE_ICONS[i % VALUE_ICONS.length];
          return (
            <Reveal key={v.name} delay={i * 70}>
              <div className="grims-card-interactive h-full p-6">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--grims-gold-muted)]"><Icon className="h-5 w-5 text-[var(--grims-gold)]" /></span>
                <div className="mt-4 text-[18px] font-black tracking-tight">{v.name}</div>
                <p className="mt-1.5 text-[13px] leading-snug text-[var(--grims-ink-secondary)]">{v.text}</p>
              </div>
            </Reveal>
          );
        })}
      </div>
    </div>
  );
}

export function Objectives() {
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1.4fr]">
      <Reveal>
        <div className="grims-eyebrow">What we are here to do</div>
        <h3 className="grims-display mt-3 text-[clamp(30px,4.5vw,56px)]">Our objectives.</h3>
        <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-[var(--grims-ink-secondary)]">{PLATFORM.fullName} launched in {PLATFORM.founded} to help lending organisations across Ghana's microfinance sector run their business from one platform.</p>
      </Reveal>
      <ol className="space-y-3">
        {PLATFORM.objectives.map((o, i) => (
          <Reveal key={i} delay={i * 80}>
            <li className="grims-card flex gap-4 p-5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--grims-navy)] text-sm font-black text-white">{i + 1}</span>
              <span className="text-[15px] leading-relaxed text-[var(--grims-ink)]">{o}</span>
            </li>
          </Reveal>
        ))}
      </ol>
    </div>
  );
}

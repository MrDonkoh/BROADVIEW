"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import { BRAND } from "@/lib/shared/platform-logo";
import { Magnetic } from "./effects";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/demo", label: "See a demo" },
  { href: "/#pricing", label: "Pricing" },
];

/** Sticky, scroll-aware pill navigation for the public marketing site (root domain). */
export function MarketingHeader() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3">
        <Link href="/" className="grims-glass flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white p-[3px] shadow-sm">
            <img src={BRAND.emblem} alt="BROADVIEW" className="h-full w-full object-contain" />
          </span>
          <span className="leading-none">
            <span className="block text-[16px] font-black tracking-tight text-[var(--grims-ink)]">BROADVIEW</span>
            <span className="mt-1 block text-[8.5px] font-bold uppercase tracking-[0.2em] text-[var(--grims-gold)]">
              Lending Platform
            </span>
          </span>
        </Link>

        <nav className={`grims-glass hidden items-center gap-0.5 rounded-full p-1.5 md:flex ${scrolled ? "shadow-lg" : ""}`}>
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="rounded-full px-4 py-2 text-[13px] font-bold text-[var(--grims-ink)] transition hover:bg-black/5"
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Magnetic strength={10}>
            <Link href="/signup" className="grims-btn-primary !px-5 !py-3 shadow-lg">
              Start free <ArrowRight className="h-4 w-4" />
            </Link>
          </Magnetic>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Menu"
            className="grims-glass flex h-11 w-11 items-center justify-center rounded-full md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-[60] bg-[rgba(20,16,8,0.5)] backdrop-blur-sm md:hidden"
          onClick={() => setOpen(false)}
        >
          <div
            className="grims-pop absolute inset-x-3 top-3 rounded-[28px] bg-[#F7F4EC] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="text-lg font-black tracking-tight">BROADVIEW</span>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded-full bg-black/5 p-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-col">
              {LINKS.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  onClick={() => setOpen(false)}
                  className="border-b border-black/5 py-3.5 text-[26px] font-black tracking-[-0.03em]"
                >
                  {l.label}
                </Link>
              ))}
            </div>
            <Link href="/signup" onClick={() => setOpen(false)} className="grims-btn-primary mt-5 w-full !py-3.5">
              Start free <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="relative z-10 mt-24 bg-[#0B1626] text-white">
      <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white p-1">
              <img src={BRAND.emblem} alt="BROADVIEW" className="h-full w-full object-contain" />
            </span>
            <span className="text-2xl font-black tracking-tight">BROADVIEW</span>
          </div>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/60">
            A multi-tenant lending management platform, giving every microfinance and small-loans
            organisation in Ghana its own isolated, brandable workspace.
          </p>
        </div>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#E2C17E]">Explore</div>
          <div className="mt-4 flex flex-col gap-2.5 text-sm text-white/75">
            <Link href="/" className="hover:text-white">Home</Link>
            <Link href="/demo" className="hover:text-white">See a demo</Link>
            <Link href="/signup" className="hover:text-white">Start your workspace</Link>
          </div>
        </div>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#E2C17E]">BROADVIEW</div>
          <div className="mt-4 flex flex-col gap-2.5 text-sm text-white/75">
            <span>Lending management platform</span>
            <span>Serving Ghana since 2026</span>
          </div>
        </div>
      </div>
      <div className="border-t border-white/10 px-5 py-5 text-center text-xs text-white/40">
        © {new Date().getFullYear()} BROADVIEW. All rights reserved.
      </div>
    </footer>
  );
}

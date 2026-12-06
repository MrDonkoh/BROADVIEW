import Link from "next/link";
import { Banknote, CloudOff, ShieldCheck, Smartphone, Palette, Database, ArrowRight, CheckCircle2 } from "lucide-react";
import { Showcase } from "@/components/landing/Showcase";
import { PRICING_PLANS } from "@/lib/shared/pricing-plans";
import { Reveal, Magnetic, TiltCard } from "./_components/effects";

const FEATURES = [
  { icon: Database, title: "Your own database", body: "Every organisation gets a fully isolated workspace — your data never shares a database with anyone else's." },
  { icon: Palette, title: "Branded to you", body: "Set your own company name, logo and colors. Your workspace, your brand, from the first login." },
  { icon: Banknote, title: "Built for lenders", body: "Clients, loan products, repayment schedules, collections and receipts — out of the box." },
  { icon: ShieldCheck, title: "Approval chains", body: "Office-level review and regional authoriser sign-off before a cedi goes out the door." },
  { icon: CloudOff, title: "Works offline", body: "Field officers keep serving clients when the network drops. It syncs the moment it returns." },
  { icon: Smartphone, title: "Mobile money ready", body: "Collect repayments by mobile money or cash, with receipts sent straight to the client's phone." },
];

const STEPS = [
  { n: "01", title: "Subscribe", body: "Pick a workspace address and pay — test mode today, real payments when you're ready." },
  { n: "02", title: "We provision", body: "A private database, your Head Office, default loan products and your admin account — set up automatically, in seconds." },
  { n: "03", title: "Start lending", body: "Add staff, add clients, and start recording loans and collections the same day." },
];

export default function MarketingHomePage() {
  return (
    <main style={{ minHeight: "100vh", background: "var(--grims-bg)", overflowX: "clip" }}>
      <div className="grims-aurora" />

      {/* ── Hero ──────────────────────────────────────────────────────────── */}
      <section className="relative z-10 mx-auto grid max-w-[1200px] gap-10 px-5 pb-16 pt-36 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:pt-44">
        <div className="grims-rise">
          <span className="grims-pill">
            <span className="grims-live-dot" /> Now live for Ghana lending organisations
          </span>
          <h1 className="mt-5 grims-display text-[42px] text-[var(--grims-ink)] sm:text-[56px]">
            Lending management, <span className="grims-gold-text">built for Ghana</span>
          </h1>
          <p className="mt-5 max-w-lg text-[1.05rem] leading-relaxed text-[var(--grims-ink-secondary)]">
            BROADVIEW gives your microfinance or lending organisation its own private, isolated
            workspace — client and loan management, collections, receipts, and reporting — set up
            automatically as soon as you subscribe.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Magnetic strength={14}>
              <Link href="/signup" className="grims-btn-primary !px-7 !py-4 !text-[14px] shadow-lg">
                Start your workspace <ArrowRight className="h-4 w-4" />
              </Link>
            </Magnetic>
            <Magnetic strength={14}>
              <Link href="/demo" className="grims-btn-ghost !px-7 !py-4 !text-[14px]">
                See a live demo
              </Link>
            </Magnetic>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] font-semibold text-[var(--grims-ink-tertiary)]">
            <span className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-[var(--grims-success)]" /> No setup fees</span>
            <span className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-[var(--grims-success)]" /> Live in seconds</span>
            <span className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-[var(--grims-success)]" /> Cancel anytime</span>
          </div>
        </div>

        <TiltCard className="grims-pop grims-float rounded-[28px]" style={{ ["--d" as string]: "150ms" }}>
          <div className="grims-card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-black/5 bg-white/70 px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-[#FF6058]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#FFBD2E]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#28CA41]" />
              <span className="ml-3 flex-1 truncate rounded-full bg-black/[0.05] px-3 py-1 text-[11px] font-semibold text-[var(--grims-ink-secondary)]">
                acme.broadview.app
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 bg-gradient-to-br from-[#F4F1EA] to-[#E9E4D6] p-5">
              {[
                { label: "Active loans", value: "1,284", tone: "var(--grims-navy)" },
                { label: "Recovery rate", value: "94%", tone: "var(--grims-success)" },
                { label: "Collected today", value: "GH₵ 48,200", tone: "var(--grims-gold)" },
                { label: "Field visits", value: "37", tone: "var(--grims-navy)" },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-2xl bg-white p-4 shadow-sm">
                  <div className="grims-label">{kpi.label}</div>
                  <div className="mt-1 text-[22px] font-black tracking-tight" style={{ color: kpi.tone }}>{kpi.value}</div>
                </div>
              ))}
              <div className="col-span-2 rounded-2xl bg-white p-4 shadow-sm">
                <div className="grims-label">Monthly repayments</div>
                <div className="mt-3 flex h-20 items-end gap-1.5">
                  {[40, 58, 46, 72, 64, 88, 76, 100].map((h, i) => (
                    <span key={i} className="flex-1 rounded-t-md" style={{ height: `${h}%`, background: i === 7 ? "var(--grims-gold)" : "var(--grims-navy)", opacity: i === 7 ? 1 : 0.75 }} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </TiltCard>
      </section>

      {/* ── Features ──────────────────────────────────────────────────────── */}
      <section className="relative z-10 mx-auto max-w-[1200px] px-5 py-16">
        <Reveal>
          <div className="mx-auto max-w-xl text-center">
            <span className="grims-eyebrow">Everything included</span>
            <h2 className="mt-3 grims-display text-[32px] text-[var(--grims-ink)] sm:text-[38px]">
              One workspace. Everything a lender needs.
            </h2>
          </div>
        </Reveal>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <Reveal key={f.title} delay={i * 60}>
              <TiltCard className="grims-card-interactive h-full rounded-[var(--radius-lg)] p-6" max={6}>
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--grims-gold-muted)]">
                  <f.icon className="h-5 w-5 text-[var(--grims-gold)]" />
                </span>
                <h3 className="mt-4 text-[16px] font-bold text-[var(--grims-ink)]">{f.title}</h3>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--grims-ink-secondary)]">{f.body}</p>
              </TiltCard>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── Product tour ──────────────────────────────────────────────────── */}
      <section className="relative z-10 mx-auto max-w-[1200px] px-5 py-16">
        <Reveal>
          <div className="mx-auto max-w-xl text-center">
            <span className="grims-eyebrow">Take a look inside</span>
            <h2 className="mt-3 grims-display text-[32px] text-[var(--grims-ink)] sm:text-[38px]">
              See how your team will work.
            </h2>
            <p className="mt-3 text-[14px] text-[var(--grims-ink-secondary)]">
              Every scene below uses sample data.{" "}
              <Link href="/demo" className="font-bold text-[var(--grims-navy)] underline underline-offset-4">
                Open the full interactive demo →
              </Link>
            </p>
          </div>
        </Reveal>
        <Reveal delay={100} className="mt-10">
          <Showcase />
        </Reveal>
      </section>

      {/* ── How it works ──────────────────────────────────────────────────── */}
      <section className="relative z-10 mx-auto max-w-[1200px] px-5 py-16">
        <Reveal>
          <div className="mx-auto max-w-xl text-center">
            <span className="grims-eyebrow">From signup to live</span>
            <h2 className="mt-3 grims-display text-[32px] text-[var(--grims-ink)] sm:text-[38px]">
              Up and running today.
            </h2>
          </div>
        </Reveal>
        <div className="mt-10 grid gap-5 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <Reveal key={s.n} delay={i * 100}>
              <div className="grims-card h-full rounded-[var(--radius-lg)] p-6">
                <span className="grims-stat-value text-[28px] text-[var(--grims-gold)]">{s.n}</span>
                <h3 className="mt-2 text-[16px] font-bold text-[var(--grims-ink)]">{s.title}</h3>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--grims-ink-secondary)]">{s.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── Pricing ───────────────────────────────────────────────────────── */}
      <section id="pricing" className="relative z-10 mx-auto max-w-[1200px] px-5 py-16">
        <Reveal>
          <div className="mx-auto max-w-xl text-center">
            <span className="grims-eyebrow">Simple, transparent pricing</span>
            <h2 className="mt-3 grims-display text-[32px] text-[var(--grims-ink)] sm:text-[38px]">
              Pick the plan that fits your organisation.
            </h2>
          </div>
        </Reveal>
        <div className="mt-10 grid gap-5 lg:grid-cols-3">
          {PRICING_PLANS.map((p, i) => (
            <Reveal key={p.code} delay={i * 80}>
              <div className="relative h-full">
                <TiltCard
                  className={`grims-card h-full rounded-[var(--radius-xl)] p-8 pt-10 text-center ${p.highlight ? "ring-2 ring-[var(--grims-gold)]" : ""}`}
                  max={6}
                >
                {p.highlight && (
                  <span className="mx-auto mb-3 inline-block rounded-full bg-[var(--grims-gold)] px-3 py-1 text-[10.5px] font-bold uppercase tracking-wide text-white">
                    Most popular
                  </span>
                )}
                <span className="grims-eyebrow">{p.name}</span>
                <div className="mt-3 flex items-end justify-center gap-1">
                  <span className="grims-display text-[40px] text-[var(--grims-ink)]">GH₵{p.priceGhs}</span>
                  <span className="mb-2 text-[13px] text-[var(--grims-ink-tertiary)]">/ month</span>
                </div>
                <p className="mt-2 text-[13px] text-[var(--grims-ink-secondary)]">{p.tagline}</p>
                <ul className="mt-5 space-y-2.5 text-left">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-[13px] text-[var(--grims-ink-secondary)]">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--grims-success)]" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Magnetic strength={12}>
                  <Link
                    href={`/signup?plan=${p.code}`}
                    className={p.highlight ? "grims-btn-primary mt-7 w-full !py-3.5 !text-[14px] shadow-lg" : "grims-btn-ghost mt-7 w-full !py-3.5 !text-[14px]"}
                  >
                    Start with {p.name} <ArrowRight className="h-4 w-4" />
                  </Link>
                </Magnetic>
                </TiltCard>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── Final CTA band ──────────────────────────────────────────────────── */}
      <section className="relative z-10 mx-auto max-w-[1200px] px-5 pb-16">
        <Reveal>
          <div className="grims-glass-dark relative overflow-hidden rounded-[var(--radius-xl)] px-8 py-14 text-center">
            <h2 className="grims-display text-[30px] sm:text-[36px]">Ready to see it with your own loans?</h2>
            <p className="mx-auto mt-3 max-w-md text-[14px] text-white/70">
              Try the interactive demo first, no signup required — or start your own workspace in seconds.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Magnetic strength={14}>
                <Link href="/demo" className="grims-btn-ghost !border-white/30 !bg-white/10 !px-7 !py-4 !text-[14px] !text-white">
                  See a live demo
                </Link>
              </Magnetic>
              <Magnetic strength={14}>
                <Link href="/signup" className="grims-btn-primary !bg-[var(--grims-gold)] !px-7 !py-4 !text-[14px]">
                  Start your workspace <ArrowRight className="h-4 w-4" />
                </Link>
              </Magnetic>
            </div>
          </div>
        </Reveal>
      </section>
    </main>
  );
}

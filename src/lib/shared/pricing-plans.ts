/**
 * Single source of truth for the three billing plans shown on the marketing
 * site and signup form. `priceMinorUnits` must match what's seeded into the
 * control DB's `plans` table (scripts/seed-control-db.mjs) — checkout looks
 * the plan up by `code` and charges whatever price is in the database, so a
 * mismatch here is cosmetic only, but keep them in sync to avoid confusion.
 */
export interface PricingPlan {
  code: string;
  name: string;
  priceGhs: number;
  tagline: string;
  features: string[];
  highlight?: boolean;
}

export const PRICING_PLANS: PricingPlan[] = [
  {
    code: "starter",
    name: "Starter",
    priceGhs: 250,
    tagline: "For a single branch finding its feet.",
    features: ["1 office", "Up to 5 staff seats", "Clients, loans, collections & receipts", "Offline field mode"],
  },
  {
    code: "growth",
    name: "Growth",
    priceGhs: 350,
    tagline: "For lenders with more than one office.",
    features: ["Up to 5 offices", "Up to 25 staff seats", "Approval chains & regional authorisers", "Accounting / GL export"],
    highlight: true,
  },
  {
    code: "scale",
    name: "Scale",
    priceGhs: 500,
    tagline: "For established, multi-branch operations.",
    features: ["Unlimited offices & staff", "Priority support", "Custom branding & SMS receipts", "Everything in Growth"],
  },
];

export const DEFAULT_PLAN_CODE = "starter";

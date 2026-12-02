/**
 * Default loan product catalogue, seeded for every new BROADVIEW workspace.
 * Used for loan records, field-visit receipts and the repayment ledger.
 *
 * Tenants can rename, add, or retire products from their workspace settings —
 * this list is just the starter set a new tenant gets provisioned with.
 *
 * `legacyReportCategories` maps categories used in older Excel-based ledgers
 * so imported loan books can be grouped correctly.
 */
export interface LoanProductDefinition {
  code: string;
  name: string;
  kind: "CASH" | "ASSET";
  defaultTenureMonths?: number;
  managedBy?: "REGIONAL_OFFICE" | "DISTRICT_OFFICE";
  legacyReportCategories: string[];
}

export const DEFAULT_LOAN_PRODUCTS: LoanProductDefinition[] = [
  {
    code: "INDIVIDUAL",
    name: "Individual Loan",
    kind: "CASH",
    managedBy: "DISTRICT_OFFICE",
    legacyReportCategories: ["CASH LOAN", "SMALL LOAN", "SMALL LOANS", "INDIVIDUAL"],
  },
  {
    code: "GROUP",
    name: "Group Loan",
    kind: "CASH",
    managedBy: "DISTRICT_OFFICE",
    legacyReportCategories: ["GROUP LOAN", "MICRO CREDIT", "GROUP", "ON-LENDING"],
  },
  {
    code: "BUSINESS_SME",
    name: "Business / SME Loan",
    kind: "CASH",
    defaultTenureMonths: 12,
    managedBy: "DISTRICT_OFFICE",
    legacyReportCategories: ["BUSINESS", "SME"],
  },
  {
    code: "EMERGENCY",
    name: "Emergency Loan",
    kind: "CASH",
    defaultTenureMonths: 6,
    managedBy: "DISTRICT_OFFICE",
    legacyReportCategories: ["EMERGENCY"],
  },
];

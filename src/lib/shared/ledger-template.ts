/**
 * Repayment ledger template definition (default v1.1).
 * Column keys are fixed; labels, widths, visibility and extra custom columns can be
 * changed by a System Administrator in BROADVIEW — every change bumps the version.
 */
export type LedgerColumnKind = "input" | "calc";

export interface LedgerTemplateColumn {
  key: string;
  label: string;
  kind: LedgerColumnKind;
  width: number;
  visible: boolean;
  custom?: boolean;
  note?: string;
}

export interface LedgerTemplateConfig {
  version: string;
  approvedBy: string;
  approvedAt: string;
  columns: LedgerTemplateColumn[];
}

const c = (key: string, label: string, kind: LedgerColumnKind, width: number, note?: string): LedgerTemplateColumn => ({
  key, label, kind, width, visible: true, note,
});

/** "Credit Officer" is the officer who first handled the case; "Assigned to" is the one working it now. */
export const CREDIT_OFFICER_LABEL = "Credit Officer (Original)";
/** Earlier wording, renamed automatically (a label an administrator chose themselves is left alone). */
export const OLD_CREDIT_OFFICER_LABELS = ["Credit Officer Responsible", "Credit Officer"];

export const DEFAULT_LEDGER_TEMPLATE: LedgerTemplateConfig = {
  version: "1.1",
  approvedBy: "BROADVIEW Admin",
  approvedAt: "2026-11-06",
  columns: [
    c("no", "No.", "calc", 6),
    c("loanNumber", "Loan Number", "input", 14, "Unique loan number. Repayments are matched on this."),
    c("clientName", "Client / Group Name", "input", 32),
    c("clientType", "Client Type", "input", 11),
    c("product", "Product", "input", 14),
    c("office", "District Office", "input", 15),
    c("creditOfficer", CREDIT_OFFICER_LABEL, "input", 24, "The officer who first handled the case. The officer working it now is in Assigned to."),
    c("contactPerson", "Contact Person", "input", 26),
    c("phone", "Phone", "input", 13),
    c("gender", "Gender", "input", 9),
    c("beneficiaries", "No. of Beneficiaries", "input", 9),
    c("businessActivity", "Business Activity", "input", 15),
    c("municipalDistrict", "Municipal / Metro District", "input", 20),
    c("constituency", "Constituency", "input", 16),
    c("location", "Location / Address", "input", 26),
    c("gpsAddress", "GPS / Ghana Post Address", "input", 20, "Used for Google Maps directions"),
    c("maps", "Google Maps", "calc", 11),
    c("guarantor", "Guarantor (Name & Contact)", "input", 24),
    c("assetRegNo", "Vehicle / Tricycle Reg. No.", "input", 16),
    c("accountNo", "Account / Cheque No.", "input", 13),
    c("loanAmount", "Loan Amount (GH₵)", "input", 14),
    c("ratePerMonth", "Interest Rate (% / month)", "input", 10, "Flat monthly rate. Interest = Loan × Rate × Tenure"),
    c("tenureMonths", "Tenure (Months)", "input", 9),
    c("frequency", "Repayment Frequency", "input", 11),
    c("agreedInterest", "Agreed Interest (GH₵) — optional", "input", 13, "Overrides the rate calculation (e.g. vehicles)"),
    c("interest", "Interest (GH₵)", "calc", 13),
    c("totalRepayable", "Total Repayable (GH₵)", "calc", 14),
    c("deposit", "Deposit / Upfront Paid (GH₵)", "input", 12),
    c("instalment", "Instalment Amount (GH₵)", "calc", 13),
    c("disbursementDate", "Disbursement Date", "input", 13),
    c("firstDueDate", "First Due Date", "input", 13, "If blank, one month after disbursement"),
    c("expiryDate", "Expiry Date", "calc", 13),
    c("paidBeforeGrims", "Opening Balance — B/F (GH₵)", "input", 14, "Total paid before this record was created in BROADVIEW"),
    c("totalPaid", "Total Paid (GH₵)", "calc", 14),
    c("outstanding", "Outstanding Balance (GH₵)", "calc", 15),
    c("principalPaid", "Principal Paid (GH₵)", "calc", 13),
    c("interestPaid", "Interest Paid (GH₵)", "calc", 13),
    c("principalOutstanding", "Principal Outstanding (GH₵)", "calc", 14),
    c("interestOutstanding", "Interest Outstanding (GH₵)", "calc", 14),
    c("instalmentsDue", "Instalments Due to Date", "calc", 10),
    c("amountDue", "Amount Due to Date (GH₵)", "calc", 14),
    c("arrears", "Arrears (GH₵)", "calc", 13),
    c("recoveryRate", "Recovery Rate", "calc", 9),
    c("lastPaymentDate", "Last Payment Date", "calc", 13),
    c("status", "Loan Status", "calc", 12),
    c("dataSource", "Data Source", "input", 22),
    c("reviewNotes", "Review Notes", "input", 50),
    c("remarks", "Remarks", "input", 30),
  ],
};

/** v1.2 layout (6-Nov-2026): columns the region asked to drop from the sheets/exports (hidden, data kept). */
export const V12_HIDDEN_KEYS = [
  "clientType", "businessActivity", "accountNo", "frequency", "agreedInterest", "deposit", "paidBeforeGrims",
  "principalPaid", "interestPaid", "principalOutstanding", "interestOutstanding", "instalmentsDue", "dataSource", "reviewNotes",
];
export const V12_LABELS: Record<string, string> = { product: "Product Type", contactPerson: "Contact Person (Name)", gender: "Gender" };
export const V12_MARK = "Layout v1.2: separate Vehicle & Tricycle sheets; unused columns removed";

export function applyV12Layout(columns: LedgerTemplateColumn[]): LedgerTemplateColumn[] {
  return columns.map((col) => ({
    ...col,
    ...(V12_HIDDEN_KEYS.includes(col.key) ? { visible: false } : {}),
    ...(V12_LABELS[col.key] ? { label: V12_LABELS[col.key] } : {}),
  }));
}

/** Keys whose position/meaning is required by the formulas — they cannot be removed (only hidden). */
export const CORE_LEDGER_KEYS = new Set(DEFAULT_LEDGER_TEMPLATE.columns.map((x) => x.key));

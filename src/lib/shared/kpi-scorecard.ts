/**
 * Credit Officer Performance Scorecard — the canonical measures, targets and weights from
 * the region's scorecard document. Shared by the server (to score officers) and the client
 * (to display the table). Management can override the weights, the target wording and the
 * monthly client-visit target; those overrides live in kpi-settings on the server.
 */
export type KpiMeasureId =
  | "portfolio_managed" | "repayments_month" | "recovery_rate" | "par"
  | "loans_fully_repaid" | "receipts_grims" | "client_visits" | "record_keeping";

export type KpiMeasure = {
  id: KpiMeasureId; measure: string; shows: string; formula: string; source: string;
  target: string; weight: number;
  /** auto = GRIMS computes it; manual = management enters it per officer. */
  kind: "auto" | "manual";
};

export const DEFAULT_VISIT_TARGET = 20;

export const DEFAULT_MEASURES: KpiMeasure[] = [
  { id: "portfolio_managed", measure: "Portfolio managed", shows: "Loans and their total value (principal + interest) under the officer", formula: "Accounts captured and verified ÷ accounts assigned × 100", source: "Repayment ledger", target: "100% of assigned accounts captured, verified & actively managed", weight: 5, kind: "auto" },
  { id: "repayments_month", measure: "Repayments received this month", shows: "Money brought in on the officer's loans during the month", formula: "Repayments received this month ÷ monthly repayment target × 100", source: "Repayments & Receipts", target: "At least 90% of the officer's monthly repayment target", weight: 25, kind: "auto" },
  { id: "recovery_rate", measure: "Recovery rate", shows: "Amount repaid ÷ amount that had fallen due", formula: "Amount recovered ÷ total that fell due in the period × 100", source: "Repayment ledger", target: "Recover at least 90% of the amount that fell due", weight: 20, kind: "auto" },
  { id: "par", measure: "Portfolio at risk (PAR)", shows: "Share of the officer's outstanding balance on loans in arrears", formula: "Outstanding on loans in arrears ÷ total outstanding × 100", source: "Repayment ledger", target: "PAR not more than 10% of outstanding portfolio", weight: 15, kind: "auto" },
  { id: "loans_fully_repaid", measure: "Loans fully repaid", shows: "Loans due for final settlement that have been cleared", formula: "Loans fully settled ÷ loans due for final settlement × 100", source: "Repayment ledger", target: "At least 90% of loans due for final settlement fully recovered", weight: 10, kind: "auto" },
  { id: "receipts_grims", measure: "Receipts issued in GRIMS", shows: "Repayments supported by an official GRIMS receipt", formula: "Transactions with GRIMS receipts ÷ total repayment transactions × 100", source: "Field Operations", target: "100% of repayments supported by GRIMS receipts", weight: 10, kind: "auto" },
  { id: "client_visits", measure: "Client visits", shows: "Field-verified visits (GPS-stamped) this month", formula: "Verified visits completed ÷ monthly visit target × 100", source: "Field Operations", target: "At least 20 verified client visits per month", weight: 10, kind: "auto" },
  { id: "record_keeping", measure: "Record keeping", shows: "Receipts and documents submitted and uploaded on time (entered by management)", formula: "Documents properly submitted ÷ documents expected × 100", source: "Physical Receipts, Document Vault", target: "100% submitted & uploaded within 48 hours", weight: 5, kind: "manual" },
];

/** Pass thresholds used when scoring (full marks at/above, proportional below). */
export const PASS = { ratio90: 0.9, full: 1.0, parMax: 0.1 };

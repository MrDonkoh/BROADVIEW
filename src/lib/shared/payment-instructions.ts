// Manual payment options shown on the signup success page while BROADVIEW
// has no business-registered payment processor account yet (Paystack/
// Flutterwave both require KYC the business doesn't have). Customers pay
// directly via mobile money or bank transfer, quoting their signup
// reference, and a super admin confirms the payment in /admin-panel/signups
// to provision the workspace.

export interface ManualPaymentMethod {
  label: string;
  accountName: string;
  accountNumber: string;
  branch?: string;
}

export const MANUAL_PAYMENT_METHODS: ManualPaymentMethod[] = [
  { label: "MTN Mobile Money", accountName: "Emmanuel Kweku Ansah Donkoh", accountNumber: "0553958870" },
  { label: "Telecel Cash", accountName: "Emmanuel Kweku Ansah Donkoh", accountNumber: "0209033465" },
  { label: "Ecobank", accountName: "Emmanuel Kweku Ansah Donkoh", accountNumber: "1441002743222", branch: "Head Office" },
];

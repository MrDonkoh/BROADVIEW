import { ai, flushGeminiObservability, geminiObservabilityOptions } from "@/lib/gemini";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";
import { OFFICE_LABELS } from "@/lib/shared/ledger";

/**
 * Reads a scanned / photographed / digital loan form and extracts the
 * fields needed for the repayment ledger. The result is only a SUGGESTION:
 * staff review and correct it in the Add Loan form before anything is saved.
 */
export interface LoanFormExtraction {
  loanNumber: string | null;
  clientName: string | null;
  clientType: "INDIVIDUAL" | "GROUP" | null;
  productCode: string | null;
  officeId: string | null;
  creditOfficer: string | null;
  contactPerson: string | null;
  phone: string | null;
  gender: string | null;
  beneficiaries: number | null;
  businessActivity: string | null;
  municipalDistrict: string | null;
  constituency: string | null;
  location: string | null;
  gpsAddress: string | null;
  guarantor: string | null;
  assetRegNo: string | null;
  accountNo: string | null;
  loanAmount: number | null;
  ratePerMonthPercent: number | null;
  tenureMonths: number | null;
  deposit: number | null;
  disbursementDate: string | null;
  firstDueDate: string | null;
  confidenceNotes: string | null;
}

const FIELDS: Record<string, { type: string | string[]; description: string; enum?: (string | null)[] }> = {
  loanNumber: { type: ["string", "null"], description: "Loan number / loan ID on the form" },
  clientName: { type: ["string", "null"], description: "Applicant or group name" },
  clientType: { type: ["string", "null"], enum: ["INDIVIDUAL", "GROUP", null], description: "GROUP if a group/association applies" },
  productCode: { type: ["string", "null"], enum: [...DEFAULT_LOAN_PRODUCTS.map((p) => p.code), null], description: `Loan product. Options: ${DEFAULT_LOAN_PRODUCTS.map((p) => `${p.code}=${p.name}`).join(", ")}` },
  officeId: { type: ["string", "null"], enum: [...Object.keys(OFFICE_LABELS), null], description: `Office handling the loan: ${Object.entries(OFFICE_LABELS).map(([k, v]) => `${k}=${v}`).join(", ")}` },
  creditOfficer: { type: ["string", "null"], description: "Credit / loan officer responsible" },
  contactPerson: { type: ["string", "null"], description: "Contact person (for groups: chairperson/secretary)" },
  phone: { type: ["string", "null"], description: "Main phone number, digits only, Ghana format starting with 0" },
  gender: { type: ["string", "null"], enum: ["MALE", "FEMALE", "GROUP", null], description: "Applicant gender" },
  beneficiaries: { type: ["number", "null"], description: "Number of beneficiaries/members" },
  businessActivity: { type: ["string", "null"], description: "Business activity / trade" },
  municipalDistrict: { type: ["string", "null"], description: "Municipal/Metropolitan/District Assembly" },
  constituency: { type: ["string", "null"], description: "Constituency" },
  location: { type: ["string", "null"], description: "Business or residential location / address / landmark" },
  gpsAddress: { type: ["string", "null"], description: "GhanaPostGPS digital address (e.g. GA-123-4567) or coordinates" },
  guarantor: { type: ["string", "null"], description: "Guarantor name(s) and contact" },
  assetRegNo: { type: ["string", "null"], description: "Vehicle / tricycle / machine registration or serial number" },
  accountNo: { type: ["string", "null"], description: "Bank account or cheque number" },
  loanAmount: { type: ["number", "null"], description: "Approved or disbursed loan amount in Ghana cedis (number only)" },
  ratePerMonthPercent: { type: ["number", "null"], description: "Interest rate PER MONTH in percent (e.g. 1 for 1%). Convert annual rates by dividing by 12." },
  tenureMonths: { type: ["number", "null"], description: "Repayment period in months" },
  deposit: { type: ["number", "null"], description: "Deposit / equity contribution paid upfront, in cedis" },
  disbursementDate: { type: ["string", "null"], description: "Disbursement date as YYYY-MM-DD" },
  firstDueDate: { type: ["string", "null"], description: "First repayment due date as YYYY-MM-DD" },
  confidenceNotes: { type: ["string", "null"], description: "Short note listing any fields that were unclear, handwritten or guessed" },
};

const SCHEMA = {
  type: "object",
  properties: Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, { type: v.type, description: v.description, ...(v.enum ? { enum: v.enum } : {}) }])),
  required: Object.keys(FIELDS),
};

const PROMPT = `You are reading a loan application / approval / disbursement form from a microfinance lending organisation in Ghana.
Extract ONLY what is written on the form. Use null for anything not present — never invent values.
Amounts are in Ghana cedis (GH₵ / GHS). Dates must be YYYY-MM-DD (forms usually write DD/MM/YYYY).
Return JSON matching the schema.`;

async function toParts(buffer: Buffer, mimeType: string, fileName: string) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer });
    return [{ text: `Form text:\n${value.slice(0, 60000)}` }];
  }
  if (lower.endsWith(".xls")) {
    throw new Error("Old .xls files cannot be read. Open it in Excel and save it as .xlsx, or upload a PDF/photo of the form.");
  }
  if (lower.endsWith(".xlsx")) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const text = wb.worksheets.slice(0, 5).map((ws) => {
      const rows: string[] = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const cells: string[] = [];
        row.eachCell({ includeEmpty: true }, (c) => cells.push(String(c.text ?? "").replace(/[\r\n,]+/g, " ")));
        rows.push(cells.join(","));
      });
      return `Sheet ${ws.name}:\n${rows.join("\n")}`;
    }).join("\n\n");
    return [{ text: `Form contents:\n${text.slice(0, 60000)}` }];
  }
  if (mimeType === "application/pdf" || mimeType.startsWith("image/")) {
    return [{ inlineData: { mimeType, data: buffer.toString("base64") } }];
  }
  throw new Error("This file type cannot be read. Use a PDF, photo (JPG/PNG), Word or Excel form.");
}

export async function readLoanForm(buffer: Buffer, mimeType: string, fileName: string, distinctId?: string): Promise<LoanFormExtraction> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Form reading is not set up: add GEMINI_API_KEY to .env.local and restart the server.");
  const parts = await toParts(buffer, mimeType, fileName);
  const response = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-3.6-flash",
    contents: [{ role: "user", parts: [{ text: PROMPT }, ...parts] }],
    config: { temperature: 0, responseMimeType: "application/json", responseJsonSchema: SCHEMA },
    ...geminiObservabilityOptions(distinctId),
  });
  await flushGeminiObservability();
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(response.text || "{}");
  } catch {
    throw new Error("The form could not be read clearly. Try a sharper photo or the PDF.");
  }
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && !Number.isNaN(Number(v.replace(/[,\s]/g, ""))) ? Number(v.replace(/[,\s]/g, "")) : null);
  const date = (v: unknown) => { const s = str(v); return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
  const pick = <T extends string>(v: unknown, allowed: readonly T[]) => (allowed.includes(v as T) ? (v as T) : null);
  return {
    loanNumber: str(data.loanNumber),
    clientName: str(data.clientName),
    clientType: pick(data.clientType, ["INDIVIDUAL", "GROUP"] as const),
    productCode: pick(data.productCode, DEFAULT_LOAN_PRODUCTS.map((p) => p.code)),
    officeId: pick(data.officeId, Object.keys(OFFICE_LABELS)),
    creditOfficer: str(data.creditOfficer),
    contactPerson: str(data.contactPerson),
    phone: str(data.phone),
    gender: pick(data.gender, ["MALE", "FEMALE", "GROUP"] as const),
    beneficiaries: num(data.beneficiaries),
    businessActivity: str(data.businessActivity),
    municipalDistrict: str(data.municipalDistrict),
    constituency: str(data.constituency),
    location: str(data.location),
    gpsAddress: str(data.gpsAddress),
    guarantor: str(data.guarantor),
    assetRegNo: str(data.assetRegNo),
    accountNo: str(data.accountNo),
    loanAmount: num(data.loanAmount),
    ratePerMonthPercent: num(data.ratePerMonthPercent),
    tenureMonths: num(data.tenureMonths),
    deposit: num(data.deposit),
    disbursementDate: date(data.disbursementDate),
    firstDueDate: date(data.firstDueDate),
    confidenceNotes: str(data.confidenceNotes),
  };
}

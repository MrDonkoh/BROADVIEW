import { ai, flushGeminiObservability, geminiObservabilityOptions } from "@/lib/gemini";

export interface DocumentAuditRequest {
  extractedText: string;
  applicantName: string;
  amountRequested: number;
}

export async function auditDocumentWithAI(request: DocumentAuditRequest, distinctId?: string) {
  const { extractedText, applicantName, amountRequested } = request;
  const response = await ai.models.generateContent({
    model: "gemini-3.6-flash",
    contents: `Audit this microfinance applicant loan document for consistency.
Applicant: ${applicantName}
Amount: GHS ${amountRequested}
Document Text:
${extractedText}`,
    config: {
      systemInstruction:
        "You are an automated document auditor for the GRIMS microfinance platform. Flag discrepancies in applicant name, income, and requested loan amounts.",
      temperature: 0.2,
    },
    ...geminiObservabilityOptions(distinctId),
  });
  await flushGeminiObservability();

  return response.text;
}

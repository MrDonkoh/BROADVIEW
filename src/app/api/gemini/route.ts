import { NextResponse } from "next/server";
import { ai, flushGeminiObservability, geminiObservabilityOptions } from "@/lib/gemini";

export async function POST(req: Request) {
  try {
    const { prompt, systemInstruction } = await req.json();

    if (!prompt) {
      return NextResponse.json({ error: "Prompt is required." }, { status: 400 });
    }

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        systemInstruction:
          systemInstruction ||
          "You are an intelligent assistant embedded in the GRIMS Microfinance Platform, assisting with loan assessment and document validation.",
        temperature: 0.7,
      },
      ...geminiObservabilityOptions(),
    });
    await flushGeminiObservability();

    return NextResponse.json({ text: response.text });
  } catch (error: any) {
    console.error("Gemini API Route Error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to generate content." },
      { status: error.status || 500 }
    );
  }
}

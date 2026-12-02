import { randomUUID } from "crypto";
import { GoogleGenAI as GoogleGenAIClient } from "@google/genai";
import { GoogleGenAI } from "@posthog/ai/gemini";
import { PostHog } from "posthog-node";

const aiSessionId = `grims-server-${process.pid}`;
let client: GoogleGenAIClient | null = null;
let posthogClient: PostHog | null = null;
let warnedMissingPostHogVariable: string | null = null;

function getPostHogClient(): PostHog | null {
  const token = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  if (!token || !host) {
    const missingVariable = token
      ? "NEXT_PUBLIC_POSTHOG_HOST"
      : "NEXT_PUBLIC_POSTHOG_KEY";
    if (process.env.NODE_ENV !== "production" && warnedMissingPostHogVariable !== missingVariable) {
      console.warn(`${missingVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVariable} is configured`);
      warnedMissingPostHogVariable = missingVariable;
    }
    return null;
  }

  if (!posthogClient) {
    posthogClient = new PostHog(token, {
      host,
      privacyMode: false,
      flushAt: 1,
      flushInterval: 0,
      requestTimeout: 2000,
      fetchRetryCount: 0,
    });
  }
  return posthogClient;
}

/**
 * Gemini client. Created on first use so GRIMS can still start (and build)
 * when GEMINI_API_KEY is not set — AI features then report a clear error instead.
 */
function getClient(): GoogleGenAIClient {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing GEMINI_API_KEY in environment variables.");
  }
  if (!client) {
    const posthog = getPostHogClient();
    client = posthog
      ? (new GoogleGenAI({ apiKey, posthog }) as unknown as GoogleGenAIClient)
      : new GoogleGenAIClient({ apiKey });
  }
  return client;
}

export function geminiObservabilityOptions(distinctId?: string) {
  return {
    ...(distinctId ? { posthogDistinctId: distinctId } : {}),
    posthogTraceId: randomUUID(),
    posthogProperties: { $ai_session_id: aiSessionId },
  };
}

export async function flushGeminiObservability() {
  await posthogClient?.flush().catch(() => {});
}

export const ai = new Proxy({} as GoogleGenAIClient, {
  get(_t, prop) {
    return (getClient() as unknown as Record<string | symbol, unknown>)[prop];
  },
});

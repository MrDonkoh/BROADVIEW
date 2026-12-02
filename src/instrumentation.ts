import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";

const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST;
const missingPostHogVariable = !posthogToken
  ? "NEXT_PUBLIC_POSTHOG_KEY"
  : !posthogHost
    ? "NEXT_PUBLIC_POSTHOG_HOST"
    : null;

if (missingPostHogVariable && process.env.NODE_ENV !== "production") {
  console.warn(`${missingPostHogVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingPostHogVariable} is configured`);
}

export const posthogLogProvider = new LoggerProvider({
  resource: resourceFromAttributes({ "service.name": "grims-platform" }),
  processors: posthogToken && posthogHost
    ? [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({
            url: `${posthogHost.replace(/\/$/, "")}/i/v1/logs`,
            headers: {
              Authorization: `Bearer ${posthogToken}`,
              "Content-Type": "application/json",
            },
          }),
        }),
      ]
    : [],
});

export const posthogLog = posthogLogProvider.getLogger("grims-posthog-exporter");

let shutdownFlushRegistered = false;

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (!shutdownFlushRegistered) {
      shutdownFlushRegistered = true;
      process.once("beforeExit", () => {
        void posthogLogProvider.forceFlush().catch(() => {});
      });
    }

    try {
      const { migrateStoreOnStartup } = await import("@/lib/server/db");
      await migrateStoreOnStartup();
    } catch (e) {
      console.warn("[GRIMS] Start-up clean-up skipped:", e);
    }
    const { startBackupScheduler } = await import("@/lib/server/backup");
    startBackupScheduler();
  }
}

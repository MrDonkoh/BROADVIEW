import net from "node:net";
import { Duplex, Readable } from "node:stream";
import type { AntivirusScanResult } from "./limits-and-types.ts";

export interface AntivirusScannerAdapter {
  readonly engineName: string;
  scanBuffer(
    buffer: Buffer,
    options?: { timeoutMs?: number }
  ): Promise<AntivirusScanResult>;
  scanStream(
    stream: Readable,
    options?: { timeoutMs?: number; maxBytes?: number }
  ): Promise<AntivirusScanResult>;
}

export interface ClamAvInstreamConfig {
  enabled?: boolean;
  host?: string;
  port?: number;
  socketPath?: string | null;
  timeoutMs?: number;
  chunkSizeBytes?: number;
  socketFactory?: () => net.Socket | Duplex;
}

/**
 * ClamAV `zINSTREAM\0` Streaming Antivirus Adapter.
 *
 * Protocol specification:
 * 1. Client sends `"zINSTREAM\0"` to `clamd` over TCP or Unix domain socket.
 * 2. Client streams file data in chunks: each chunk is preceded by a 4-byte
 *    unsigned big-endian integer indicating chunk length.
 * 3. Client sends a 4-byte zero integer (`0x00000000`) to signal end-of-stream.
 * 4. `clamd` replies with `"stream: OK\0"`, `"stream: <Signature> FOUND\0"`, or `"stream: <Reason> ERROR\0"`.
 *
 * Security invariants:
 * - Never treats `SCANNER_UNAVAILABLE`, `SCANNER_TIMEOUT`, or `SCANNER_ERROR` as `CLEAN`.
 * - Diagnostic summaries sanitize internal filesystem paths and network addresses.
 */
export class ClamAvInstreamAdapter implements AntivirusScannerAdapter {
  public readonly engineName = "ClamAV-INSTREAM";
  private readonly config: Required<
    Pick<ClamAvInstreamConfig, "enabled" | "host" | "port" | "timeoutMs" | "chunkSizeBytes">
  > & {
    socketPath: string | null;
    socketFactory: (() => net.Socket | Duplex) | null;
  };

  constructor(config?: ClamAvInstreamConfig) {
    const envEnabled =
      config?.enabled !== undefined
        ? config.enabled
        : process.env.BROADVIEW_CLAMAV_ENABLED === "true" ||
          Boolean(process.env.BROADVIEW_CLAMAV_HOST || process.env.BROADVIEW_CLAMAV_SOCKET);

    this.config = {
      enabled: envEnabled,
      host: config?.host || process.env.BROADVIEW_CLAMAV_HOST || "127.0.0.1",
      port: Number(config?.port || process.env.BROADVIEW_CLAMAV_PORT || 3310),
      socketPath:
        config?.socketPath !== undefined
          ? config.socketPath
          : process.env.BROADVIEW_CLAMAV_SOCKET || null,
      timeoutMs: config?.timeoutMs ?? Number(process.env.BROADVIEW_CLAMAV_TIMEOUT_MS || 10000),
      chunkSizeBytes: config?.chunkSizeBytes ?? 64 * 1024, // 64 KB chunks
      socketFactory: config?.socketFactory || null,
    };
  }

  private openSocket(): net.Socket | Duplex {
    if (this.config.socketFactory) {
      return this.config.socketFactory();
    }
    if (this.config.socketPath) {
      return net.createConnection({ path: this.config.socketPath });
    }
    return net.createConnection({
      host: this.config.host,
      port: this.config.port,
    });
  }

  public async queryVersion(timeoutMs = 2500): Promise<string | null> {
    if (!this.config.enabled) return null;

    return new Promise<string | null>((resolve) => {
      let settled = false;
      const done = (val: string | null) => {
        if (!settled) {
          settled = true;
          resolve(val);
        }
      };

      const socket = this.openSocket();

      const chunks: Buffer[] = [];
      if ("setTimeout" in socket && typeof socket.setTimeout === "function") {
        socket.setTimeout(timeoutMs);
      }

      const timer = setTimeout(() => {
        socket.destroy();
        done(null);
      }, timeoutMs);

      socket.on("connect", () => {
        socket.write(Buffer.from("zVERSION\0", "ascii"));
      });

      socket.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        if (chunk.includes(0x00) || chunk.includes(0x0a)) {
          socket.end();
        }
      });

      socket.on("end", () => {
        clearTimeout(timer);
        const raw = Buffer.concat(chunks)
          .toString("utf8")
          .replace(/\0/g, "")
          .trim();
        done(raw ? raw.slice(0, 120) : null);
      });

      socket.on("timeout", () => {
        clearTimeout(timer);
        socket.destroy();
        done(null);
      });

      socket.on("error", () => {
        clearTimeout(timer);
        socket.destroy();
        done(null);
      });
    });
  }

  public async scanBuffer(
    buffer: Buffer,
    options?: { timeoutMs?: number }
  ): Promise<AntivirusScanResult> {
    const stream = Readable.from(
      this.sliceBufferIntoChunks(buffer, this.config.chunkSizeBytes)
    );
    return this.scanStream(stream, {
      timeoutMs: options?.timeoutMs,
      maxBytes: buffer.byteLength,
    });
  }

  private *sliceBufferIntoChunks(
    buffer: Buffer,
    chunkSize: number
  ): Generator<Buffer> {
    let offset = 0;
    while (offset < buffer.byteLength) {
      const end = Math.min(offset + chunkSize, buffer.byteLength);
      yield buffer.subarray(offset, end);
      offset = end;
    }
  }

  public async scanStream(
    stream: Readable,
    options?: { timeoutMs?: number; maxBytes?: number }
  ): Promise<AntivirusScanResult> {
    const startTime = Date.now();
    const scannedAt = new Date().toISOString();
    const timeoutMs = options?.timeoutMs ?? this.config.timeoutMs;

    if (!this.config.enabled) {
      return {
        verdict: "SCANNER_UNAVAILABLE",
        scannerEngine: this.engineName,
        scannerVersion: null,
        signatureName: null,
        scannedAt,
        durationMs: Date.now() - startTime,
        diagnosticSummary:
          "External ClamAV scanner is not enabled or configured in this environment.",
      };
    }

    const versionPromise = this.queryVersion(Math.min(1500, timeoutMs));

    return new Promise<AntivirusScanResult>((resolve) => {
      let settled = false;
      const finish = async (
        partial: Omit<AntivirusScanResult, "scannerVersion" | "durationMs" | "scannedAt">
      ) => {
        if (settled) return;
        settled = true;
        const scannerVersion = await versionPromise.catch(() => null);
        resolve({
          ...partial,
          scannerVersion,
          scannedAt,
          durationMs: Date.now() - startTime,
        });
      };

      const socket = this.openSocket();

      const responseChunks: Buffer[] = [];
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        socket.destroy();
        void finish({
          verdict: "SCANNER_TIMEOUT",
          scannerEngine: this.engineName,
          signatureName: null,
          diagnosticSummary:
            "Antivirus scan timed out before receiving a verdict from the scanner service.",
        });
      }, timeoutMs);

      socket.on("connect", async () => {
        try {
          // 1. Send zINSTREAM\0 command header
          socket.write(Buffer.from("zINSTREAM\0", "ascii"));

          // 2. Stream chunks with 4-byte big-endian length prefix
          for await (const rawChunk of stream) {
            if (settled || timedOut || socket.destroyed) return;
            const buf = Buffer.isBuffer(rawChunk)
              ? rawChunk
              : Buffer.from(rawChunk);

            let offset = 0;
            while (offset < buf.byteLength) {
              const slice = buf.subarray(
                offset,
                Math.min(offset + this.config.chunkSizeBytes, buf.byteLength)
              );
              const header = Buffer.alloc(4);
              header.writeUInt32BE(slice.byteLength, 0);
              const canContinue = socket.write(Buffer.concat([header, slice]));
              if (!canContinue) {
                await new Promise<void>((res) => socket.once("drain", res));
              }
              offset += slice.byteLength;
            }
          }

          // 3. Send 4-byte zero terminator (0x00000000)
          if (!settled && !timedOut && !socket.destroyed) {
            const terminator = Buffer.alloc(4, 0);
            socket.write(terminator);
          }
        } catch {
          clearTimeout(timer);
          socket.destroy();
          void finish({
            verdict: "SCANNER_ERROR",
            scannerEngine: this.engineName,
            signatureName: null,
            diagnosticSummary:
              "Error occurred while streaming payload bytes to the antivirus scanner.",
          });
        }
      });

      socket.on("data", (data: Buffer) => {
        responseChunks.push(data);
        if (data.includes(0x00) || data.includes(0x0a)) {
          socket.end();
        }
      });

      socket.on("end", () => {
        clearTimeout(timer);
        if (settled || timedOut) return;
        const reply = Buffer.concat(responseChunks)
          .toString("utf8")
          .replace(/\0/g, "")
          .trim();

        const parsed = parseClamAvInstreamReply(reply, this.engineName);
        void finish(parsed);
      });

      socket.on("close", () => {
        clearTimeout(timer);
        if (settled || timedOut) return;
        if (responseChunks.length > 0) {
          const reply = Buffer.concat(responseChunks)
            .toString("utf8")
            .replace(/\0/g, "")
            .trim();
          const parsed = parseClamAvInstreamReply(reply, this.engineName);
          void finish(parsed);
        } else {
          void finish({
            verdict: "SCANNER_ERROR",
            scannerEngine: this.engineName,
            signatureName: null,
            diagnosticSummary:
              "Antivirus scanner closed connection without returning a verdict.",
          });
        }
      });

      socket.on("error", (err: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        if (settled || timedOut) return;
        const code = err.code || "UNKNOWN";
        if (
          code === "ECONNREFUSED" ||
          code === "ENOENT" ||
          code === "EHOSTUNREACH" ||
          code === "ENOTFOUND" ||
          code === "EPERM" ||
          code === "EACCES"
        ) {
          void finish({
            verdict: "SCANNER_UNAVAILABLE",
            scannerEngine: this.engineName,
            signatureName: null,
            diagnosticSummary:
              "Antivirus scanner service is unreachable or unavailable.",
          });
        } else {
          void finish({
            verdict: "SCANNER_ERROR",
            scannerEngine: this.engineName,
            signatureName: null,
            diagnosticSummary:
              "Antivirus scanner communication error encountered during stream transfer.",
          });
        }
      });
    });
  }
}

/**
 * Parses a raw `clamd` INSTREAM reply string into a structured verdict.
 * Never treats an empty, malformed, or error reply as CLEAN.
 */
export function parseClamAvInstreamReply(
  rawReply: string,
  engineName = "ClamAV-INSTREAM"
): Omit<AntivirusScanResult, "scannerVersion" | "durationMs" | "scannedAt"> {
  const cleaned = (rawReply || "").replace(/\0/g, "").trim();

  // Exact clean match: "stream: OK"
  if (/^stream:\s*OK$/i.test(cleaned)) {
    return {
      verdict: "CLEAN",
      scannerEngine: engineName,
      signatureName: null,
      diagnosticSummary: "Verified clean by ClamAV INSTREAM scan.",
    };
  }

  // Infected match: "stream: <Signature> FOUND"
  const foundMatch = /^stream:\s*(.+?)\s+FOUND$/i.exec(cleaned);
  if (foundMatch) {
    const signature = foundMatch[1]!.trim().slice(0, 120);
    return {
      verdict: "INFECTED",
      scannerEngine: engineName,
      signatureName: signature,
      diagnosticSummary: `Malware or suspicious signature detected by antivirus scanner (${signature}).`,
    };
  }

  // Scanner error match: "stream: <Reason> ERROR" or any other unexpected response
  return {
    verdict: "SCANNER_ERROR",
    scannerEngine: engineName,
    signatureName: null,
    diagnosticSummary:
      "Antivirus scanner returned an error or unrecognized response; file held as unverified.",
  };
}

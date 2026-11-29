// Langfuse tracing via the public ingestion API. Never blocks guests: failures are
// dropped and counted (PRD 5, lane "Langfuse unavailable").
import { config, hasLangfuse } from "./config";

export const tracingStats = { sent: 0, dropped: 0 };

export interface TraceInput {
  name: string; // "parse_reply" | "tick" | ...
  input?: unknown;
  output?: unknown;
  metadata?: Record<string, unknown>;
  model?: string;
  usage?: { input: number; output: number };
  latencyMs?: number;
}

export async function trace(t: TraceInput): Promise<string | null> {
  const id = crypto.randomUUID();
  if (!hasLangfuse()) return null;
  const now = new Date().toISOString();
  const auth = Buffer.from(`${config.langfusePublicKey}:${config.langfuseSecretKey}`).toString("base64");
  const batch: unknown[] = [
    {
      id: crypto.randomUUID(),
      type: "trace-create",
      timestamp: now,
      body: { id, name: t.name, input: t.input, output: t.output, metadata: t.metadata, timestamp: now },
    },
  ];
  if (t.model) {
    batch.push({
      id: crypto.randomUUID(),
      type: "generation-create",
      timestamp: now,
      body: {
        id: crypto.randomUUID(),
        traceId: id,
        name: t.name,
        model: t.model,
        input: t.input,
        output: t.output,
        usage: t.usage ? { input: t.usage.input, output: t.usage.output, unit: "TOKENS" } : undefined,
        metadata: t.metadata,
        startTime: new Date(Date.now() - (t.latencyMs ?? 0)).toISOString(),
        endTime: now,
      },
    });
  }
  try {
    const res = await fetch(`${config.langfuseHost.replace(/\/$/, "")}/api/public/ingestion`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify({ batch }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(String(res.status));
    tracingStats.sent++;
    return id;
  } catch {
    tracingStats.dropped++;
    return null;
  }
}

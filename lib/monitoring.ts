import { persistSystemError } from "./admin-config";

// Pass only fixed operation names or framework route patterns. Raw exception text,
// request URLs, headers, and bodies may contain prompts, sign-in codes or share IDs.
export async function reportFailure(area: string, operation: string, error?: unknown, status?: number) {
  const kind = error instanceof Error && /^(Type|Syntax|Range|Reference|URI|Eval|Aggregate|Timeout)?Error$/.test(error.name)
    ? error.name : "Error";
  const route = operation.replace(/[^a-zA-Z0-9/._[\]-]/g, "").slice(0, 100);
  const tags = { area, operation: route, kind, ...(status ? { status: String(status) } : {}) };
  const eventId = crypto.randomUUID().replaceAll("-", "");
  const message = `AisodChat ${area} · ${route} · ${kind}`;
  console.error(JSON.stringify({ event: "aisod_error", eventId, ...tags }));
  void persistSystemError({ area, operation: route, kind, status: status ?? null });

  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  try {
    const url = new URL(dsn);
    const project = url.pathname.split("/").pop();
    if (!url.username || !project || url.protocol !== "https:") throw new Error();
    const envelope = [
      { event_id: eventId, sent_at: new Date().toISOString(), dsn },
      { type: "event" },
      { event_id: eventId, level: "error", platform: "javascript", message, tags,
        timestamp: Date.now() / 1000, environment: process.env.NODE_ENV, release: process.env.VERCEL_GIT_COMMIT_SHA },
    ].map((part) => JSON.stringify(part)).join("\n");
    const res = await fetch(`${url.origin}/api/${project}/envelope/`, {
      method: "POST", headers: { "Content-Type": "application/x-sentry-envelope" },
      body: envelope, signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) throw new Error();
  } catch {
    console.warn("AisodChat error forwarding unavailable");
  }
}

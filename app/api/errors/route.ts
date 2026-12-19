import { reportFailure } from "@/lib/monitoring";

// Public, including the sign-in screen. Accept a finite set of labels only and
// collapse repeats for one minute per worker so an error loop can't flood Sentry.
const lastSeen = new Map<string, number>();

export async function POST(req: Request) {
  const length = Number(req.headers.get("content-length"));
  if (req.headers.get("sec-fetch-site") === "cross-site" || !(length > 0 && length <= 48)) {
    return new Response(null, { status: 400 });
  }
  const label = await req.text();
  if (!/^(runtime|promise|render|sync)\.(workspace|share|copy|other)\.(TypeError|ReferenceError|Error)$/.test(label)) {
    return new Response(null, { status: 400 });
  }
  const now = Date.now();
  if (now - (lastSeen.get(label) ?? 0) >= 60_000) {
    lastSeen.set(label, now);
    await reportFailure("browser", label);
  }
  return new Response(null, { status: 204 });
}

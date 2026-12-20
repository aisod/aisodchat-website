import type { User } from "@supabase/supabase-js";
import { getAppConfig } from "./admin-config";
import { subscription } from "./billing";
import { type Metric, type Usage } from "./plans";
import { supabaseAdmin } from "./supabase-server";
import { reportFailure } from "./monitoring";

// Keep local development usable before the migration. Deployed builds always fail closed.
export const preview = process.env.NODE_ENV === "development" && !process.env.VERCEL &&
  process.env.AISOD_DATABASE_LIMITS !== "1";
const dev = globalThis as typeof globalThis & { aisodCounters?: Map<string, Usage> };
const zero = (): Usage => ({ messages: 0, images: 0, voice: 0, titles: 0 });
const utcDay = () => new Date().toISOString().slice(0, 10);
export const nextReset = () => new Date(Date.parse(utcDay()) + 86_400_000).toISOString();

function localUsage(uid: string) {
  const key = `${utcDay()}:${uid}`;
  const counters = dev.aisodCounters ??= new Map();
  if (!counters.has(key)) counters.set(key, zero());
  return counters.get(key)!;
}

export function readAllLocalUsage(): Map<string, Usage> {
  const prefix = `${utcDay()}:`;
  const result = new Map<string, Usage>();
  for (const [key, usage] of dev.aisodCounters ?? []) {
    if (key.startsWith(prefix)) result.set(key.slice(prefix.length), { ...usage });
  }
  return result;
}

export async function resetUserUsage(uid: string): Promise<void> {
  if (preview) {
    dev.aisodCounters?.delete(`${utcDay()}:${uid}`);
    return;
  }
  const { error } = await supabaseAdmin().from("ai_usage").delete().eq("user_id", uid).eq("day", utcDay());
  if (error) throw new Error("Could not reset usage");
}

export async function readUsage(uid: string): Promise<Usage> {
  if (preview) return localUsage(uid);
  const { data, error } = await supabaseAdmin().from("ai_usage")
    .select("metric,used").eq("user_id", uid).eq("day", utcDay());
  if (error) throw new Error("Could not read usage");
  const counts = zero();
  for (const { metric, used } of data) counts[metric as Metric] = used;
  return counts;
}

// Count accepted attempts before contacting the provider, even if the client disconnects.
export async function checkUsage(user: User, metric: Metric, units = 1): Promise<Response | null> {
  try {
    const [{ plan }, config] = await Promise.all([subscription(user), getAppConfig()]);
    const limit = config.limits[plan][metric];
    if (preview) {
      const counts = localUsage(user.id);
      if (counts[metric] + units <= limit) {
        counts[metric] += units;
        return null;
      }
    } else {
      const { data, error } = await supabaseAdmin().rpc("take_ai_usage", {
        p_user: user.id, p_metric: metric, p_units: units, p_limit: limit,
      });
      if (error || !Number.isInteger(data)) throw new Error("Usage check failed");
      if (data > 0) return null;
    }
    const resetsAt = nextReset();
    const hint = units > 1 ? " Try a single image." : "";
    return Response.json({
      error: `Your ${plan} plan allows ${limit} ${metric === "voice" ? "voice replies" : metric} per day. This request would exceed that limit.${hint} Limits reset at 00:00 UTC.`,
      metric, resetsAt,
    }, { status: 429, headers: { "Retry-After": String(Math.ceil((Date.parse(resetsAt) - Date.now()) / 1000)) } });
  } catch (error) {
    await reportFailure("usage", metric, error);
    return Response.json({ error: "We couldn’t check your daily usage. Please try again shortly." }, { status: 503 });
  }
}

import { accountFromRequest } from "@/lib/supabase-server";
import { billingEnabled, billingUrl, subscription } from "@/lib/billing";
import { nextReset, preview, readUsage } from "@/lib/usage";
import { reportFailure } from "@/lib/monitoring";
import { getAppConfig } from "@/lib/admin-config";
import type { PlanSummary } from "@/lib/plans";

export async function GET(req: Request) {
  const user = await accountFromRequest(req);
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  try {
    const [{ plan, canManage }, used, config] = await Promise.all([
      subscription(user),
      readUsage(user.id),
      getAppConfig(),
    ]);
    return Response.json({
      plan, used, limits: config.limits[plan], resetsAt: nextReset(), preview, canManage,
      canUpgrade: billingEnabled() && !canManage && plan === "Free",
    } satisfies PlanSummary, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    await reportFailure("billing", "summary", error);
    return Response.json({ error: "Couldn’t load your plan. Please try again." }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const user = await accountFromRequest(req);
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!billingEnabled()) return Response.json({ error: "Billing is unavailable." }, { status: 503 });
  try {
    // Don't sell a paid plan if the usage store isn't ready.
    await readUsage(user.id);
    return Response.json({ url: await billingUrl(user) });
  } catch (error) {
    await reportFailure("billing", "session", error);
    return Response.json({ error: "Couldn’t open Stripe. Please try again." }, { status: 502 });
  }
}

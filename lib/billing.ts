import type { User } from "@supabase/supabase-js";
import { supabaseAdmin } from "./supabase-server";
import type { Plan } from "./plans";

function appOrigin() {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "");
    if (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost")) {
      return url.origin;
    }
  } catch { /* No checkout until a trusted return address is set. */ }
  return null;
}

export function billingEnabled() {
  if (process.env.NODE_ENV === "development" && process.env.STRIPE_SECRET_KEY?.includes("_live_")) return false;
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRO_PRICE_ID && appOrigin());
}

async function stripe<T>(path: string, fields?: Record<string, string>, key?: string): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: fields ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: fields ? new URLSearchParams(fields) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Stripe returned ${res.status}`);
  return res.json();
}

interface Subscription {
  status: string;
  items: { data: { price: { id: string } }[] };
}

function customerId(user: User): string | undefined {
  // Only the Auth admin can set app_metadata. Never accept a customer ID from the browser.
  const value = user.app_metadata.stripe_customer_id;
  if (typeof value === "string" && /^cus_[A-Za-z0-9]+$/.test(value)) return value;
}

export function isCompedPro(user: User): boolean {
  const until = user.app_metadata?.comp_pro_until;
  if (typeof until !== "string" || !until) return false;
  if (until === "forever") return true;
  const ts = Date.parse(until);
  return Number.isFinite(ts) && ts > Date.now();
}

// Check Stripe directly, so redirects, cached tokens and webhook delivery never grant access.
export async function subscription(user: User): Promise<{ plan: Plan; canManage: boolean }> {
  const comped = isCompedPro(user);
  const customer = customerId(user);
  if (!customer) return { plan: comped ? "Pro" : "Free", canManage: false };
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_PRO_PRICE_ID) {
    if (comped) return { plan: "Pro", canManage: false };
    throw new Error("Missing billing configuration");
  }
  const { data } = await stripe<{ data: Subscription[] }>(`subscriptions?customer=${customer}&limit=100`);
  const relevant = data.filter((s) => s.items.data.some(({ price }) => price.id === process.env.STRIPE_PRO_PRICE_ID));
  const active = relevant.some((s) => s.status === "active" || s.status === "trialing");
  return {
    plan: active || comped ? "Pro" : "Free",
    canManage: billingEnabled() && relevant.some((s) => !["canceled", "incomplete_expired"].includes(s.status)),
  };
}

interface Session { id: string; url: string; status: string; mode: string; client_reference_id?: string }

export async function billingUrl(user: User): Promise<string> {
  if (!billingEnabled()) throw new Error("Billing unavailable");
  const returnUrl = `${appOrigin()}/?billing=return`;
  let customer = customerId(user);
  if (!customer) {
    const created = await stripe<{ id: string }>("customers", {
      "metadata[aisod_user_id]": user.id,
      ...(user.email ? { email: user.email } : {}),
    }, `aisod-customer-${user.id}`);
    const { error } = await supabaseAdmin().auth.admin.updateUserById(user.id, {
      app_metadata: { stripe_customer_id: created.id },
    });
    if (error) throw new Error("Customer link failed");
    customer = created.id;
  } else if ((await subscription(user)).canManage) {
    const portal = await stripe<{ url: string }>("billing_portal/sessions", { customer, return_url: returnUrl });
    return portal.url;
  }

  // Reuse an unfinished Checkout and deduplicate simultaneous clicks across tabs.
  const { data } = await stripe<{ data: Session[] }>(`checkout/sessions?customer=${customer}&limit=10`);
  const open = data.find((s) => s.status === "open" && s.mode === "subscription" && s.client_reference_id === user.id);
  if (open) return open.url;
  const session = await stripe<Session>("checkout/sessions", {
    mode: "subscription",
    customer,
    client_reference_id: user.id,
    "line_items[0][price]": process.env.STRIPE_PRO_PRICE_ID!,
    "line_items[0][quantity]": "1",
    success_url: returnUrl,
    cancel_url: returnUrl,
  }, `aisod-checkout-${customer}-${data[0]?.id ?? "first"}`);
  return session.url;
}

import { NextRequest, NextResponse } from "next/server";
import { bearer, supabaseAdmin, userIdFromToken } from "@/lib/supabase-server";
import { sendPushToUser } from "@/lib/push";

interface SubscriptionBody {
  endpoint?: string;
  keys?: { p256dh?: string; auth?: string };
}

// Save this device's push subscription
export async function POST(req: NextRequest) {
  const uid = await userIdFromToken(bearer(req));
  if (!uid) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const sub = (await req.json()) as SubscriptionBody;
  if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth)
    return NextResponse.json({ error: "Invalid subscription" }, { status: 400 });
  const { error } = await supabaseAdmin().from("push_subscriptions").upsert({
    endpoint: sub.endpoint,
    user_id: uid,
    p256dh: sub.keys.p256dh,
    auth: sub.keys.auth,
    user_agent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

// Remove this device's subscription
export async function DELETE(req: NextRequest) {
  const uid = await userIdFromToken(bearer(req));
  if (!uid) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { endpoint } = (await req.json()) as { endpoint?: string };
  if (endpoint) await supabaseAdmin().from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", uid);
  return NextResponse.json({ ok: true });
}

// Send a test notification to all of the user's devices
export async function PUT(req: NextRequest) {
  const uid = await userIdFromToken(bearer(req));
  if (!uid) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const delivered = await sendPushToUser(uid, {
    title: "AisodChat",
    body: "Notifications are working. You'll hear from Aisod when a reply is ready.",
    url: "/",
    tag: "aisod-test",
  });
  return NextResponse.json({ ok: true, delivered });
}

import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { requireUser, supabaseAdmin } from "@/lib/supabase-server";
import { reportFailure } from "@/lib/monitoring";
import { SHARE_BUCKET, type SharedChat, type SharedMessage } from "@/lib/share";

// Creates a public, read-only snapshot of a chat and returns its link id.
export async function POST(req: NextRequest) {
  const uid = await requireUser(req);
  if (!uid) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { title?: string; messages?: SharedMessage[] } | null;
  if (!body?.messages?.length) return NextResponse.json({ error: "Nothing to share yet." }, { status: 400 });

  const messages: SharedMessage[] = body.messages.slice(0, 400).map((m) => ({
    role: m.role === "user" ? "user" : "assistant",
    content: String(m.content ?? "").slice(0, 60000),
    attachments: Array.isArray(m.attachments) ? m.attachments.slice(0, 10).map((a) => String(a).slice(0, 200)) : undefined,
    sources: Array.isArray(m.sources)
      ? m.sources.slice(0, 8).map((s) => ({ title: String(s.title).slice(0, 200), domain: String(s.domain).slice(0, 100), url: String(s.url).slice(0, 500) }))
      : undefined,
    // Images must already be in this user's storage folder
    image:
      m.image?.path && m.image.path.startsWith(`${uid}/`) && !m.image.path.includes("..")
        ? { path: m.image.path, prompt: String(m.image.prompt ?? "").slice(0, 2000), aspectRatio: m.image.aspectRatio }
        : undefined,
  }));

  const snapshot: SharedChat = {
    v: 1,
    title: String(body.title || "Shared chat").slice(0, 120),
    createdAt: new Date().toISOString(),
    messages,
  };
  const key = crypto.randomBytes(12).toString("hex");
  const { error } = await supabaseAdmin()
    .storage.from(SHARE_BUCKET)
    .upload(`${uid}/shares/${key}.json`, JSON.stringify(snapshot), { contentType: "application/json", upsert: false });
  if (error) {
    await reportFailure("storage", "create-share", error);
    return NextResponse.json({ error: "Couldn't create the link." }, { status: 500 });
  }
  return NextResponse.json({ id: `${uid}.${key}` });
}

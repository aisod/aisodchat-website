import { NextRequest, NextResponse } from "next/server";
import { requireUser, supabaseAdmin } from "@/lib/supabase-server";
import { parseShareId, SHARE_BUCKET } from "@/lib/share";
import { loadSharedChat } from "@/lib/share-server";
import { reportFailure } from "@/lib/monitoring";

// Public: anyone with the link can read the snapshot. Image links are re-signed for a day.
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const chat = await loadSharedChat(id);
  if (!chat) return NextResponse.json({ error: "This link was removed or never existed." }, { status: 404 });
  return NextResponse.json(chat, { headers: { "Cache-Control": "private, max-age=60" } });
}

// The owner removes the link.
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const uid = await requireUser(req);
  const share = parseShareId((await ctx.params).id);
  if (!uid || !share || share.uid !== uid) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { error } = await supabaseAdmin().storage.from(SHARE_BUCKET).remove([share.path]);
  if (error) {
    await reportFailure("storage", "revoke-share", error);
    return NextResponse.json({ error: "Couldn't revoke this link. Try again." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}

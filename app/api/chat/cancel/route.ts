import { NextRequest, NextResponse } from "next/server";
import { cancelledTurns } from "@/lib/background-reply";

// The user pressed Stop (or sent a new message): don't finish this reply in the background.
export async function POST(req: NextRequest) {
  const { assistantMsgId } = (await req.json().catch(() => ({}))) as { assistantMsgId?: string };
  if (assistantMsgId) {
    cancelledTurns.add(assistantMsgId);
    setTimeout(() => cancelledTurns.delete(assistantMsgId), 10 * 60 * 1000);
  }
  return NextResponse.json({ ok: true });
}

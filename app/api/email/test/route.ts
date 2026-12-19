import { NextRequest, NextResponse } from "next/server";
import { bearer, userIdFromToken } from "@/lib/supabase-server";
import { sendNotificationEmailToUser } from "@/lib/email";

export async function POST(req: NextRequest) {
  const uid = await userIdFromToken(bearer(req));
  if (!uid) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const result = await sendNotificationEmailToUser(
    uid,
    {
      title: "Email notifications are working",
      body: "You'll receive an email from AisodChat when a long reply, document, or image finishes while you're away.",
    },
    { force: true }
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.error || "Couldn't send email." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id: result.id });
}

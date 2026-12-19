import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { recordAudit } from "@/lib/admin-config";
import { listPublicShares } from "@/lib/admin-data";
import { reportFailure } from "@/lib/monitoring";
import { parseShareId, SHARE_BUCKET } from "@/lib/share";
import { supabaseAdmin } from "@/lib/supabase-server";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  try {
    const shares = await listPublicShares(80);
    return Response.json({ shares }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    await reportFailure("admin", "shares-list", err);
    return Response.json({ error: "Couldn’t load shared links." }, { status: 503 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  const rawId = typeof body.id === "string" ? body.id : req.nextUrl.searchParams.get("id") ?? "";
  const parsed = parseShareId(rawId.trim());
  if (!parsed) {
    return Response.json({ error: "Invalid share link ID." }, { status: 400 });
  }

  try {
    const { error } = await supabaseAdmin().storage.from(SHARE_BUCKET).remove([parsed.path]);
    if (error) {
      await reportFailure("admin", "shares-delete", error);
      return Response.json({ error: "Couldn’t revoke shared link." }, { status: 500 });
    }
    const actorEmail = auth.user.email ?? auth.user.id;
    await recordAudit(actorEmail, "revoke_share", rawId.trim(), { path: parsed.path, ownerId: parsed.uid });
    return Response.json({ ok: true, id: rawId.trim() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    await reportFailure("admin", "shares-delete", err);
    return Response.json({ error: "Couldn’t revoke shared link." }, { status: 500 });
  }
}

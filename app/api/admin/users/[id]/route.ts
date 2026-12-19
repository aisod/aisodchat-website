import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { recordAudit } from "@/lib/admin-config";
import { clearAdminDataCache } from "@/lib/admin-data";
import { reportFailure } from "@/lib/monitoring";
import { supabaseAdmin } from "@/lib/supabase-server";
import { resetUserUsage } from "@/lib/usage";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ActionBody =
  | { action: "comp_pro"; days?: number | "forever" | "revoke" | null }
  | { action: "suspend"; suspended?: boolean }
  | { action: "reset_quota" }
  | { action: "sign_out" }
  | { action: "set_admin"; isAdmin?: boolean };

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return Response.json({ error: "Invalid user ID." }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as ActionBody | null;
  if (!body || typeof body.action !== "string") {
    return Response.json({ error: "Action is required." }, { status: 400 });
  }

  const admin = supabaseAdmin();
  const actorEmail = auth.user.email ?? auth.user.id;

  try {
    const { data: lookup, error: lookupErr } = await admin.auth.admin.getUserById(id);
    if (lookupErr || !lookup?.user) {
      return Response.json({ error: "User not found." }, { status: 404 });
    }
    const target = lookup.user;
    const targetLabel = target.email ?? target.id;
    const currentMeta = { ...(target.app_metadata ?? {}) } as Record<string, unknown>;

    if (body.action === "comp_pro") {
      let until: string | null = null;
      if (body.days === "forever") {
        until = "forever";
      } else if (body.days === 0 || body.days === null || body.days === "revoke") {
        until = null;
      } else {
        const n = Math.round(Number(body.days));
        if (!Number.isFinite(n) || n < 1 || n > 3650) {
          return Response.json({ error: "Choose 7, 30, 90 days, forever, or revoke." }, { status: 400 });
        }
        until = new Date(Date.now() + n * 86_400_000).toISOString();
      }
      const nextMeta = { ...currentMeta, comp_pro_until: until };
      const { error } = await admin.auth.admin.updateUserById(id, { app_metadata: nextMeta });
      if (error) {
        return Response.json({ error: error.message || "Couldn’t update Pro access." }, { status: 500 });
      }
      clearAdminDataCache();
      await recordAudit(actorEmail, until ? "comp_pro" : "revoke_comp_pro", targetLabel, {
        days: body.days ?? null,
        until,
      });
      return Response.json(
        { ok: true, action: body.action, userId: id, compProUntil: until },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    if (body.action === "suspend") {
      const suspended = Boolean(body.suspended);
      if (suspended && id === auth.user.id) {
        return Response.json({ error: "You can’t suspend your own admin account." }, { status: 400 });
      }
      const nextMeta: Record<string, unknown> = {
        ...currentMeta,
        suspended,
        ...(suspended ? { revoked_before: new Date().toISOString() } : {}),
      };
      const { error } = await admin.auth.admin.updateUserById(id, {
        app_metadata: nextMeta,
        ban_duration: suspended ? "876000h" : "none",
      });
      if (error) {
        return Response.json({ error: error.message || "Couldn’t update suspension." }, { status: 500 });
      }
      clearAdminDataCache();
      await recordAudit(actorEmail, suspended ? "suspend_user" : "unsuspend_user", targetLabel, {
        suspended,
      });
      return Response.json(
        { ok: true, action: body.action, userId: id, suspended },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    if (body.action === "reset_quota") {
      await resetUserUsage(id);
      clearAdminDataCache();
      await recordAudit(actorEmail, "reset_quota", targetLabel, {});
      return Response.json(
        { ok: true, action: body.action, userId: id },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    if (body.action === "sign_out") {
      if (id === auth.user.id) {
        return Response.json({ error: "Use Settings to sign out of your own session." }, { status: 400 });
      }
      const revokedBefore = new Date().toISOString();
      const nextMeta = { ...currentMeta, revoked_before: revokedBefore };
      const { error } = await admin.auth.admin.updateUserById(id, { app_metadata: nextMeta });
      if (error) {
        return Response.json({ error: error.message || "Couldn’t revoke sessions." }, { status: 500 });
      }
      try {
        await admin.auth.admin.signOut(id, "global");
      } catch {
        // revoked_before already invalidates existing JWTs immediately
      }
      clearAdminDataCache();
      await recordAudit(actorEmail, "force_sign_out", targetLabel, { revokedBefore });
      return Response.json(
        { ok: true, action: body.action, userId: id, revokedBefore },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    if (body.action === "set_admin") {
      const makeAdmin = Boolean(body.isAdmin);
      if (!makeAdmin && id === auth.user.id) {
        return Response.json({ error: "You can’t remove your own admin role." }, { status: 400 });
      }
      const nextMeta = { ...currentMeta, role: makeAdmin ? "admin" : null };
      const { error } = await admin.auth.admin.updateUserById(id, { app_metadata: nextMeta });
      if (error) {
        return Response.json({ error: error.message || "Couldn’t update role." }, { status: 500 });
      }
      clearAdminDataCache();
      await recordAudit(actorEmail, makeAdmin ? "grant_admin" : "revoke_admin", targetLabel, {
        isAdmin: makeAdmin,
      });
      return Response.json(
        { ok: true, action: body.action, userId: id, isAdmin: makeAdmin },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    return Response.json({ error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    await reportFailure("admin", "user-action", err);
    return Response.json({ error: "Action failed. Please try again." }, { status: 500 });
  }
}

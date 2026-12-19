import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { getAppConfig, recordAudit, updateAppConfig, type AppConfigPatch } from "@/lib/admin-config";
import { clearAdminDataCache } from "@/lib/admin-data";
import { reportFailure } from "@/lib/monitoring";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  const config = await getAppConfig(refresh);
  return Response.json(config, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json().catch(() => null)) as AppConfigPatch | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Invalid config payload." }, { status: 400 });
  }

  try {
    const actorEmail = auth.user.email ?? auth.user.id;
    const updated = await updateAppConfig(body, actorEmail);
    clearAdminDataCache();
    await recordAudit(actorEmail, "update_config", "global", {
      ...(typeof body.signupsEnabled === "boolean" ? { signupsEnabled: body.signupsEnabled } : {}),
      ...(typeof body.imagesEnabled === "boolean" ? { imagesEnabled: body.imagesEnabled } : {}),
      ...(typeof body.abliteratedEnabled === "boolean" ? { abliteratedEnabled: body.abliteratedEnabled } : {}),
      ...(typeof body.maintenanceBanner === "string" ? { maintenanceBanner: body.maintenanceBanner.trim().slice(0, 120) } : {}),
      ...(body.limits ? { limits: body.limits } : {}),
    });
    return Response.json(updated, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    await reportFailure("admin", "config-update", err);
    return Response.json({ error: "Couldn’t save configuration." }, { status: 500 });
  }
}

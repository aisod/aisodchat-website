import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { listSystemErrors } from "@/lib/admin-config";
import { groupRecentErrors, loadAdminOverview } from "@/lib/admin-data";
import { reportFailure } from "@/lib/monitoring";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  try {
    const [overview, errData] = await Promise.all([
      loadAdminOverview(refresh),
      listSystemErrors(150),
    ]);
    return Response.json(
      {
        generatedAt: overview.generatedAt,
        health: overview.health,
        pendingMigrations: overview.pendingMigrations,
        groupedErrors: groupRecentErrors(errData.events),
        recentErrors: errData.events.slice(0, 60),
        errorsPersisted: errData.persisted,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    await reportFailure("admin", "health", err);
    return Response.json({ error: "Couldn’t load health status." }, { status: 503 });
  }
}

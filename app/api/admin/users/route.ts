import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { getAppConfig } from "@/lib/admin-config";
import { loadAdminUsers } from "@/lib/admin-data";
import { billingEnabled } from "@/lib/billing";
import { reportFailure } from "@/lib/monitoring";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
  const filter = (req.nextUrl.searchParams.get("filter") ?? "all").trim().toLowerCase();
  const refresh = req.nextUrl.searchParams.get("refresh") === "1";

  try {
    const [{ rows, pendingMigrations }, config] = await Promise.all([
      loadAdminUsers(refresh),
      getAppConfig(refresh),
    ]);

    const isAtQuota = (u: (typeof rows)[number]) => {
      const lim = config.limits[u.plan];
      return (
        u.todayUsage.messages >= lim.messages ||
        u.todayUsage.images >= lim.images ||
        u.todayUsage.voice >= lim.voice
      );
    };

    const counts = {
      all: rows.length,
      pro: rows.filter((u) => u.plan === "Pro").length,
      free: rows.filter((u) => u.plan === "Free").length,
      comp: rows.filter((u) => u.planSource === "comp").length,
      quota: rows.filter(isAtQuota).length,
      suspended: rows.filter((u) => u.suspended).length,
    };

    let filtered = rows;
    if (filter === "pro") filtered = filtered.filter((u) => u.plan === "Pro");
    else if (filter === "free") filtered = filtered.filter((u) => u.plan === "Free");
    else if (filter === "comp") filtered = filtered.filter((u) => u.planSource === "comp");
    else if (filter === "quota") filtered = filtered.filter(isAtQuota);
    else if (filter === "suspended") filtered = filtered.filter((u) => u.suspended);

    if (q) {
      filtered = filtered.filter(
        (u) =>
          u.email.toLowerCase().includes(q) ||
          u.name.toLowerCase().includes(q) ||
          u.id.toLowerCase().includes(q) ||
          (u.stripeCustomerId?.toLowerCase().includes(q) ?? false)
      );
    }

    return Response.json(
      {
        users: filtered,
        counts,
        limits: config.limits,
        pendingMigrations,
        billingEnabled: billingEnabled(),
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    await reportFailure("admin", "users-list", err);
    return Response.json({ error: "Couldn’t load users." }, { status: 503 });
  }
}

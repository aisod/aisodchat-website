import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { loadAdminOverview } from "@/lib/admin-data";
import { reportFailure } from "@/lib/monitoring";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  try {
    const data = await loadAdminOverview(refresh);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    await reportFailure("admin", "overview", err);
    return Response.json({ error: "Couldn’t load admin overview." }, { status: 503 });
  }
}

import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { listAuditLog } from "@/lib/admin-config";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const limit = Number(req.nextUrl.searchParams.get("limit") ?? 150);
  const data = await listAuditLog(Number.isFinite(limit) ? limit : 150);
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}

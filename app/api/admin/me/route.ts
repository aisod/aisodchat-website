import { isAdminUser } from "@/lib/admin-auth";
import { accountFromRequest } from "@/lib/supabase-server";

export async function GET(req: Request) {
  const user = await accountFromRequest(req);
  if (!user) {
    return Response.json({ error: "Please sign in again." }, { status: 401 });
  }
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    "";
  return Response.json(
    {
      isAdmin: isAdminUser(user),
      id: user.id,
      email: user.email ?? "",
      name,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

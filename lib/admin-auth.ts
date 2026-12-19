import type { User } from "@supabase/supabase-js";
import { accountFromRequest } from "./supabase-server";

/**
 * Checks whether a Supabase Auth user has admin access.
 * Authorization ONLY trusts server-controlled `app_metadata.role` or the
 * server-only `ADMIN_EMAILS` allowlist — never client-editable `user_metadata`.
 */
export function isAdminUser(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.app_metadata?.role === "admin") return true;
  const email = (user.email ?? "").trim().toLowerCase();
  if (!email) return false;
  const allow = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return allow.includes(email);
}

export async function requireAdmin(
  req: Request
): Promise<{ user: User } | { error: Response }> {
  const user = await accountFromRequest(req);
  if (!user) {
    return {
      error: Response.json({ error: "Please sign in again." }, { status: 401 }),
    };
  }
  if (!isAdminUser(user)) {
    return {
      error: Response.json(
        { error: "Admin access is required for this area." },
        { status: 403 }
      ),
    };
  }
  return { user };
}

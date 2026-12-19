import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let admin: SupabaseClient | null = null;

/** Server-only admin client (secret key — bypasses RLS, never send to the browser). */
export function supabaseAdmin(): SupabaseClient {
  if (!admin) {
    admin = createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_SECRET_KEY as string, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}

function jwtIssuedAtMs(token: string): number | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const payload = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { iat?: number };
    return typeof payload.iat === "number" ? payload.iat * 1000 : null;
  } catch {
    return null;
  }
}

/** Read the current account from Auth. Client profile fields never determine billing. */
async function accountFromToken(token: string | null | undefined) {
  if (!token) return null;
  const { data, error } = await supabaseAdmin().auth.getUser(token);
  if (error || !data.user) return null;
  const user = data.user;
  if (user.app_metadata?.suspended === true) return null;
  const bannedUntil = (user as typeof user & { banned_until?: string | null }).banned_until;
  if (bannedUntil && Date.parse(bannedUntil) > Date.now()) return null;
  const revokedBefore = typeof user.app_metadata?.revoked_before === "string"
    ? Date.parse(user.app_metadata.revoked_before)
    : NaN;
  if (Number.isFinite(revokedBefore)) {
    const iat = jwtIssuedAtMs(token);
    if (iat !== null && iat < revokedBefore) return null;
  }
  return user;
}

export function accountFromRequest(req: Request) {
  return accountFromToken(bearer(req));
}

export async function userIdFromToken(token: string | null | undefined): Promise<string | null> {
  return (await accountFromToken(token))?.id ?? null;
}

/** The signed-in user's id from the request's bearer token, or null. */
export async function requireUser(req: Request): Promise<string | null> {
  return (await accountFromRequest(req))?.id ?? null;
}

export function bearer(req: Request): string | null {
  const h = req.headers.get("authorization") || "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : null;
}

/** Find an existing Auth user by email without creating one. */
export async function findAuthUserByEmail(email: string) {
  const target = email.trim().toLowerCase();
  if (!target) return null;
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabaseAdmin().auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) return null;
    const hit = data.users.find((u) => (u.email ?? "").trim().toLowerCase() === target);
    if (hit) return hit;
    if (data.users.length < 1000) break;
  }
  return null;
}

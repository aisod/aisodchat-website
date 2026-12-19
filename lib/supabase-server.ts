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

/** Read the current account from Auth. Client profile fields never determine billing. */
async function accountFromToken(token: string | null | undefined) {
  if (!token) return null;
  const { data, error } = await supabaseAdmin().auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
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

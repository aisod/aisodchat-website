import { NextRequest, NextResponse } from "next/server";
import { findAuthUserByEmail, supabaseAdmin } from "@/lib/supabase-server";
import { reportFailure } from "@/lib/monitoring";
import { getAppConfig } from "@/lib/admin-config";
import { normalizeEmail, OTP_COOKIE_NAME, OTP_LENGTH, verifyOtpChallenge } from "@/lib/otp-auth";

export async function POST(req: NextRequest) {
  let body: { email?: unknown; code?: unknown };
  try {
    body = (await req.json()) as { email?: unknown; code?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const email = normalizeEmail(body.email);
  const code = typeof body.code === "string" ? body.code.replace(/\D/g, "") : "";
  if (!email || code.length !== OTP_LENGTH) {
    return NextResponse.json({ error: "Enter the 6-digit code from your email." }, { status: 400 });
  }

  const cookieValue = req.cookies.get(OTP_COOKIE_NAME)?.value;
  const result = verifyOtpChallenge(cookieValue, email, code);
  if (!result.ok) {
    const res = NextResponse.json({ error: result.error }, { status: 400 });
    if (result.clearCookie) {
      res.cookies.delete(OTP_COOKIE_NAME);
    }
    return res;
  }

  const config = await getAppConfig();
  if (!config.signupsEnabled) {
    const existing = await findAuthUserByEmail(result.email);
    if (!existing) {
      const res = NextResponse.json(
        { error: "New signups are temporarily paused." },
        { status: 403 }
      );
      res.cookies.delete(OTP_COOKIE_NAME);
      return res;
    }
    if (existing.app_metadata?.suspended === true) {
      const res = NextResponse.json(
        { error: "This account has been suspended." },
        { status: 403 }
      );
      res.cookies.delete(OTP_COOKIE_NAME);
      return res;
    }
  }

  // Generate a one-time Supabase magiclink token for the verified email (creates user if new).
  const { data, error } = await supabaseAdmin().auth.admin.generateLink({
    type: "magiclink",
    email: result.email,
  });

  if (error || !data?.properties?.hashed_token) {
    await reportFailure("auth", "session", error, error?.status);
    const res = NextResponse.json(
      { error: error?.message || "Couldn't finish signing you in. Request a new code." },
      { status: 500 }
    );
    res.cookies.delete(OTP_COOKIE_NAME);
    return res;
  }

  const res = NextResponse.json({
    ok: true,
    tokenHash: data.properties.hashed_token,
    type: data.properties.verification_type || "magiclink",
  });
  res.cookies.delete(OTP_COOKIE_NAME);
  return res;
}

import { NextRequest, NextResponse } from "next/server";
import { sendResendEmail } from "@/lib/email";
import { reportFailure } from "@/lib/monitoring";
import { getAppConfig } from "@/lib/admin-config";
import { findAuthUserByEmail } from "@/lib/supabase-server";
import {
  buildOtpEmail,
  checkIpLimit,
  checkSendCooldown,
  createOtpChallenge,
  normalizeEmail,
  OTP_COOKIE_NAME,
  OTP_TTL_MS,
  recordSend,
} from "@/lib/otp-auth";

export async function POST(req: NextRequest) {
  let body: { email?: unknown };
  try {
    body = (await req.json()) as { email?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const email = normalizeEmail(body.email);
  if (!email) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }

  const config = await getAppConfig();
  if (!config.signupsEnabled) {
    const existing = await findAuthUserByEmail(email);
    if (!existing) {
      return NextResponse.json(
        { error: "New signups are temporarily paused. Existing accounts can still sign in." },
        { status: 403 }
      );
    }
    if (existing.app_metadata?.suspended === true) {
      return NextResponse.json(
        { error: "This account has been suspended." },
        { status: 403 }
      );
    }
  }

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  const ipLimit = checkIpLimit(ip);
  if (!ipLimit.ok) {
    return NextResponse.json(
      { error: `Too many sign-in codes requested. Try again in ${Math.ceil(ipLimit.retryAfterSec / 60)} min.` },
      { status: 429 }
    );
  }

  const cooldown = checkSendCooldown(email);
  if (!cooldown.ok) {
    return NextResponse.json(
      { error: `Please wait ${cooldown.retryAfterSec}s before requesting another code.` },
      { status: 429 }
    );
  }

  let challenge: ReturnType<typeof createOtpChallenge>;
  try {
    challenge = createOtpChallenge(email);
  } catch (err) {
    await reportFailure("auth", "challenge", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication service is not configured." },
      { status: 500 }
    );
  }

  const { subject, text, html } = buildOtpEmail(email, challenge.code, process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin);
  const sent = await sendResendEmail({ to: email, subject, text, html });
  if (!sent.ok) {
    await reportFailure("auth", "delivery");
    return NextResponse.json({ error: "Couldn't send the sign-in code. Try again shortly." }, { status: 502 });
  }

  recordSend(email);

  const res = NextResponse.json({ ok: true });
  res.cookies.set(OTP_COOKIE_NAME, challenge.cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(OTP_TTL_MS / 1000),
  });
  return res;
}

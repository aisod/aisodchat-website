import crypto from "node:crypto";

export const OTP_COOKIE_NAME = "aisod_otp_challenge";
export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const OTP_RESEND_COOLDOWN_MS = 25 * 1000; // 25s server-side guard (UI shows 30s)
export const OTP_MAX_ATTEMPTS = 5;

const AISOD_LOGO_URL =
  process.env.NEXT_PUBLIC_APP_LOGO_URL ||
  "https://raw.githubusercontent.com/aisod/aisodchat-website/main/public/icon-192.png";

interface OtpRuntimeState {
  lastSentByEmail: Map<string, number>;
  sendsByIp?: Map<string, number[]>;
  attemptsByNonce: Map<string, { count: number; exp: number }>;
  usedNonces: Map<string, number>;
}

const g = globalThis as unknown as { __aisodOtpState?: OtpRuntimeState };
const state: OtpRuntimeState = (g.__aisodOtpState ??= {
  lastSentByEmail: new Map(),
  attemptsByNonce: new Map(),
  usedNonces: new Map(),
});

function pruneExpired(now: number) {
  for (const [k, ts] of state.lastSentByEmail) {
    if (now - ts > OTP_TTL_MS) state.lastSentByEmail.delete(k);
  }
  for (const [k, v] of state.attemptsByNonce) {
    if (v.exp < now) state.attemptsByNonce.delete(k);
  }
  for (const [k, exp] of state.usedNonces) {
    if (exp < now) state.usedNonces.delete(k);
  }
}

function signingSecret(): string {
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.VAPID_PRIVATE_KEY;
  if (!secret) {
    throw new Error("Server OTP signing secret is not configured.");
  }
  return secret;
}

function hmacHex(payload: string): string {
  return crypto.createHmac("sha256", signingSecret()).update(payload).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function checkSendCooldown(email: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  pruneExpired(now);
  const last = state.lastSentByEmail.get(email);
  if (last && now - last < OTP_RESEND_COOLDOWN_MS) {
    const retryAfterSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - last)) / 1000);
    return { ok: false, retryAfterSec };
  }
  return { ok: true };
}

export function recordSend(email: string) {
  state.lastSentByEmail.set(email, Date.now());
}

const IP_WINDOW_MS = 15 * 60 * 1000;
const IP_MAX_SENDS = 8;

/** Stops one device from mass-emailing codes to many addresses (best effort, per server instance). */
export function checkIpLimit(ip: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const map = (state.sendsByIp ??= new Map<string, number[]>());
  const recent = (map.get(ip) ?? []).filter((t) => now - t < IP_WINDOW_MS);
  if (recent.length >= IP_MAX_SENDS) {
    map.set(ip, recent);
    return { ok: false, retryAfterSec: Math.ceil((IP_WINDOW_MS - (now - recent[0])) / 1000) };
  }
  recent.push(now);
  map.set(ip, recent);
  if (map.size > 5000) map.clear();
  return { ok: true };
}

/** Generate a cryptographically random 6-digit numeric code and its signed cookie token. */
export function createOtpChallenge(email: string): { code: string; cookieValue: string; exp: number } {
  const code = crypto.randomInt(0, 10 ** OTP_LENGTH).toString().padStart(OTP_LENGTH, "0");
  const nonce = crypto.randomBytes(16).toString("hex");
  const exp = Date.now() + OTP_TTL_MS;
  const codeMac = hmacHex(`otp-code:${email}:${code}:${nonce}:${exp}`);
  const metaSig = hmacHex(`otp-meta:${email}:${nonce}:${exp}:${codeMac}`);
  const payload = JSON.stringify({ email, nonce, exp, codeMac, metaSig });
  const cookieValue = Buffer.from(payload, "utf8").toString("base64url");
  return { code, cookieValue, exp };
}

export type VerifyChallengeResult =
  | { ok: true; email: string }
  | { ok: false; error: string; clearCookie?: boolean };

export function verifyOtpChallenge(
  cookieValue: string | undefined,
  email: string,
  code: string
): VerifyChallengeResult {
  const now = Date.now();
  pruneExpired(now);

  if (!cookieValue) {
    return { ok: false, error: "Your sign-in code has expired. Request a new code." };
  }

  let parsed: { email?: string; nonce?: string; exp?: number; codeMac?: string; metaSig?: string };
  try {
    parsed = JSON.parse(Buffer.from(cookieValue, "base64url").toString("utf8"));
  } catch {
    return { ok: false, error: "Invalid verification session. Request a new code.", clearCookie: true };
  }

  const { email: cEmail, nonce, exp, codeMac, metaSig } = parsed;
  if (!cEmail || !nonce || typeof exp !== "number" || !codeMac || !metaSig) {
    return { ok: false, error: "Invalid verification session. Request a new code.", clearCookie: true };
  }

  const expectedMetaSig = hmacHex(`otp-meta:${cEmail}:${nonce}:${exp}:${codeMac}`);
  if (!safeEqualHex(metaSig, expectedMetaSig)) {
    return { ok: false, error: "Invalid verification session. Request a new code.", clearCookie: true };
  }

  if (cEmail !== email) {
    return { ok: false, error: "That code belongs to a different email. Request a new code." };
  }

  if (now > exp) {
    return { ok: false, error: "That code has expired. Request a new 6-digit code.", clearCookie: true };
  }

  if (state.usedNonces.has(nonce)) {
    return { ok: false, error: "That code has already been used. Request a new code.", clearCookie: true };
  }

  const attempts = state.attemptsByNonce.get(nonce) ?? { count: 0, exp };
  if (attempts.count >= OTP_MAX_ATTEMPTS) {
    state.usedNonces.set(nonce, exp);
    return { ok: false, error: "Too many incorrect attempts. Request a new code.", clearCookie: true };
  }

  const expectedCodeMac = hmacHex(`otp-code:${cEmail}:${code}:${nonce}:${exp}`);
  if (!safeEqualHex(codeMac, expectedCodeMac)) {
    attempts.count += 1;
    state.attemptsByNonce.set(nonce, attempts);
    const remaining = OTP_MAX_ATTEMPTS - attempts.count;
    if (remaining <= 0) {
      state.usedNonces.set(nonce, exp);
      return { ok: false, error: "Too many incorrect attempts. Request a new code.", clearCookie: true };
    }
    return { ok: false, error: "Incorrect 6-digit code. Check your email and try again." };
  }

  state.usedNonces.set(nonce, exp);
  state.attemptsByNonce.delete(nonce);
  return { ok: true, email: cEmail };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Build the AisodChat sign-in email.
 * Subject follows the "Your <App> security code: 123456" pattern so Gmail shows its
 * "Code Requested" card with a one-tap "Copy code" button (same as Vercel's emails).
 */
export function buildOtpEmail(
  email: string,
  code: string,
  appUrl: string
): { subject: string; text: string; html: string } {
  const copyUrl = escapeHtml(`${appUrl.replace(/\/$/, "")}/copy#${code}`);
  const digitTiles = code
    .split("")
    .map(
      (d) =>
        `<td style="padding:0 4px 0 0;"><div style="width:30px;height:40px;line-height:40px;background-color:#ffffff;border-radius:4px;text-align:center;font-size:24px;font-weight:400;color:#1f1f1f;">${escapeHtml(d)}</div></td>`
    )
    .join("");
  const safeEmail = escapeHtml(email);
  const safeCode = escapeHtml(code);
  const safeLogo = escapeHtml(AISOD_LOGO_URL);

  const subject = `Your AisodChat security code: ${code}`;
  const text = [
    `Your AisodChat security code: ${code}`,
    "",
    "Enter this code in AisodChat to sign in. It expires in 15 minutes and can only be used once.",
    "",
    "If you didn't request this code, you can safely ignore this email.",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Your AisodChat security code: ${safeCode}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111111;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#ffffff;padding:40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:465px;border:1px solid #eaeaea;border-radius:8px;">
            <tr>
              <td align="center" style="padding:32px 32px 0 32px;">
                <img src="${safeLogo}" alt="AisodChat" width="48" height="48" style="display:block;width:48px;height:48px;border-radius:12px;border:0;" />
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:24px 32px 0 32px;">
                <h1 style="margin:0;font-size:24px;font-weight:400;line-height:1.3;color:#111111;">
                  Your <strong>AisodChat</strong> security code
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 0 32px;font-size:14px;line-height:24px;color:#111111;">
                Hello,<br />
                Use the code below to sign in to AisodChat as <strong>${safeEmail}</strong>.
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#eef2f7;border-radius:12px;">
                  <tr>
                    <td style="padding:20px 20px 0 20px;font-size:15px;color:#3c4043;">Your sign-in code</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 20px 0 20px;">
                      <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>${digitTiles}</tr></table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:20px 20px 20px 20px;">
                      <a href="${copyUrl}" target="_blank" style="display:inline-block;background-color:#0b5394;color:#ffffff;font-size:15px;font-weight:500;text-decoration:none;padding:12px 26px;border-radius:24px;">Copy code</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 32px 32px;font-size:14px;line-height:24px;color:#111111;">
                This code expires in 15 minutes and can only be used once.
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px;"><hr style="border:none;border-top:1px solid #eaeaea;margin:0;" /></td>
            </tr>
            <tr>
              <td style="padding:20px 32px 28px 32px;font-size:12px;line-height:20px;color:#666666;">
                If you didn&rsquo;t request this code, you can safely ignore this email. Someone may have typed your email address by mistake.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}

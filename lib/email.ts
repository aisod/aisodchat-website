import { supabaseAdmin } from "./supabase-server";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM = "AisodChat <no-reply@aisodinstitute.tech>";

export interface EmailPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailResult {
  ok: boolean;
  id?: string;
  error?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Send an email via Resend REST API using RESEND_API_KEY. */
export async function sendResendEmail(payload: EmailPayload): Promise<EmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: "RESEND_API_KEY is not configured." };

  const from = process.env.RESEND_FROM_EMAIL || DEFAULT_FROM;
  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; error?: string };
    if (!res.ok) {
      return { ok: false, error: body.message || body.error || `Resend HTTP ${res.status}` };
    }
    return { ok: true, id: body.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to reach Resend." };
  }
}

export interface NotificationEmailPayload {
  title: string;
  body: string;
  url?: string;
}

/** Send a notification email to a user if email notifications are enabled in their settings. */
export async function sendNotificationEmailToUser(
  userId: string,
  payload: NotificationEmailPayload,
  options?: { force?: boolean }
): Promise<EmailResult> {
  const db = supabaseAdmin();
  const [{ data: authData, error: authErr }, { data: profile }] = await Promise.all([
    db.auth.admin.getUserById(userId),
    db.from("profiles").select("settings").eq("id", userId).maybeSingle(),
  ]);

  if (authErr || !authData?.user?.email) {
    return { ok: false, error: "User email not found." };
  }

  const settings = (profile?.settings as { emailNotifications?: boolean } | null) ?? null;
  if (!options?.force && settings && settings.emailNotifications === false) {
    return { ok: false, error: "Email notifications are disabled." };
  }

  const subject = payload.title ? `AisodChat: ${payload.title}` : "AisodChat notification";
  const safeTitle = escapeHtml(payload.title || "AisodChat");
  const safeBody = escapeHtml(payload.body);
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0F172A;">
      <div style="font-size:15px;font-weight:600;color:#0066FF;margin-bottom:12px;">AisodChat</div>
      <h2 style="font-size:18px;margin:0 0 8px 0;color:#0F172A;">${safeTitle}</h2>
      <p style="font-size:14px;line-height:1.6;margin:0;color:#334155;">${safeBody}</p>
      <hr style="border:none;border-top:1px solid #E2E8F0;margin:20px 0;" />
      <p style="font-size:12px;color:#94A3B8;margin:0;">You can manage email notifications in AisodChat Settings → Account.</p>
    </div>
  `.trim();

  return sendResendEmail({
    to: authData.user.email,
    subject,
    text: `${payload.title || "AisodChat"}\n\n${payload.body}`,
    html,
  });
}

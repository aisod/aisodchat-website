"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AisodLogo } from "./AisodLogo";
import { GoogleIcon } from "./Icons";
import { supabase } from "@/lib/supabase-client";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 30;
const EMPTY_DIGITS = () => Array<string>(OTP_LENGTH).fill("");

function friendlyAuthError(error: { code?: string; message: string }) {
  if (error.code === "otp_expired") return "That code is invalid or expired. Try again or request a new one.";
  if (/rate limit|too many|for security purposes/i.test(error.message)) {
    return "Too many attempts. Wait a minute and try again.";
  }
  if (/provider is not enabled/i.test(error.message)) return "Google sign-in isn't set up yet. Use email for now.";
  return error.message;
}

export function AuthScreen() {
  const [step, setStep] = useState<"choose" | "email" | "code">("choose");
  const [email, setEmail] = useState("");
  const [digits, setDigits] = useState<string[]>(EMPTY_DIGITS);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState<"send" | "verify" | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [shakeCount, setShakeCount] = useState(0);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const lastAutoSubmittedRef = useRef<string | null>(null);

  const code = digits.join("");
  const isCodeComplete = digits.every((d) => d.length === 1);

  // Only show "Continue with Google" when it's switched on in Supabase Auth
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return;
    fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
      .then((r) => r.json())
      .then((s: { external?: { google?: boolean } }) => setGoogleEnabled(Boolean(s.external?.google)))
      .catch(() => {});
  }, []);

  // Countdown timer for resend button
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  // Focus first OTP block when entering the code step
  useEffect(() => {
    if (step === "code") {
      const id = window.requestAnimationFrame(() => inputRefs.current[0]?.focus());
      return () => window.cancelAnimationFrame(id);
    }
  }, [step]);

  const applyPastedText = useCallback((raw: string, startIndex = 0) => {
    const pasted = raw.replace(/\D/g, "");
    if (!pasted) return false;

    setError(null);
    setInfo(null);
    lastAutoSubmittedRef.current = null;
    const chars = pasted.slice(0, OTP_LENGTH).split("");
    const startAt = chars.length >= OTP_LENGTH ? 0 : startIndex;
    setDigits((prev) => {
      const next = [...prev];
      chars.forEach((ch, offset) => {
        if (startAt + offset < OTP_LENGTH) {
          next[startAt + offset] = ch;
        }
      });
      return next;
    });
    const nextFocus = Math.min(startAt + chars.length, OTP_LENGTH - 1);
    inputRefs.current[nextFocus]?.focus();
    return true;
  }, []);

  // Allow pasting the 6-digit code anywhere on the screen when on the code step
  useEffect(() => {
    if (step !== "code") return;
    const onWindowPaste = (event: ClipboardEvent) => {
      if (busy) return;
      const target = event.target as HTMLElement | null;
      if (target && inputRefs.current.includes(target as HTMLInputElement)) return;
      const text = event.clipboardData?.getData("text") ?? "";
      if (applyPastedText(text, 0)) {
        event.preventDefault();
      }
    };
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [step, busy, applyPastedText]);

  const handlePasteFromClipboard = async () => {
    if (busy) return;
    setError(null);
    setInfo(null);
    try {
      if (!navigator.clipboard?.readText) {
        setInfo("Press Ctrl+V (or Cmd+V) to paste your 6-digit code.");
        inputRefs.current[0]?.focus();
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!applyPastedText(text, 0)) {
        setError("No digits found on your clipboard. Copy the 6-digit code from your email first.");
        inputRefs.current[0]?.focus();
      }
    } catch {
      setInfo("Press Ctrl+V (or Cmd+V) to paste your 6-digit code.");
      inputRefs.current[0]?.focus();
    }
  };

  const verifyCode = useCallback(
    async (token: string) => {
      if (busy || token.length !== OTP_LENGTH) return;
      setError(null);
      setInfo(null);
      setBusy("verify");
      try {
        const res = await fetch("/api/auth/otp/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, code: token }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          tokenHash?: string;
          type?: "magiclink" | "email" | "signup";
          error?: string;
        };
        if (!res.ok || !data.tokenHash) {
          setError(data.error || "That code is invalid or expired. Try again or request a new one.");
          setShakeCount((c) => c + 1);
          window.requestAnimationFrame(() => inputRefs.current[OTP_LENGTH - 1]?.focus());
          return;
        }
        const { error: err } = await supabase().auth.verifyOtp({
          token_hash: data.tokenHash,
          type: data.type || "magiclink",
        });
        if (err) {
          setError(friendlyAuthError(err));
          setShakeCount((c) => c + 1);
          window.requestAnimationFrame(() => inputRefs.current[OTP_LENGTH - 1]?.focus());
        }
      } catch {
        setError("Couldn't verify the code. Try again.");
        setShakeCount((c) => c + 1);
      } finally {
        setBusy(null);
      }
    },
    [busy, email]
  );

  // Auto-submit once all 6 digits are entered
  useEffect(() => {
    if (step !== "code" || !isCodeComplete || busy) return;
    if (lastAutoSubmittedRef.current === code) return;
    lastAutoSubmittedRef.current = code;
    void verifyCode(code);
  }, [step, isCodeComplete, code, busy, verifyCode]);

  const sendCode = async (resend = false) => {
    if (busy) return;
    setError(null);
    setInfo(null);
    setBusy("send");

    const address = email.trim().toLowerCase();
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: address }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        return setError(data.error || "Couldn't send a code. Try again.");
      }
      setEmail(address);
      setDigits(EMPTY_DIGITS());
      lastAutoSubmittedRef.current = null;
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setStep("code");
      if (resend) {
        setInfo("A new 6-digit code is on its way.");
        window.requestAnimationFrame(() => inputRefs.current[0]?.focus());
      }
    } catch {
      setError("Couldn't send a code. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    setError(null);
    lastAutoSubmittedRef.current = null;

    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = "";
        return next;
      });
      return;
    }

    // Handle single digit vs OS autofill / multi-character input
    if (cleaned.length === 1) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = cleaned;
        return next;
      });
      if (index < OTP_LENGTH - 1) {
        inputRefs.current[index + 1]?.focus();
      }
      return;
    }

    const chars = cleaned.slice(0, OTP_LENGTH).split("");
    const startAt = chars.length >= OTP_LENGTH ? 0 : index;
    setDigits((prev) => {
      const next = [...prev];
      chars.forEach((ch, offset) => {
        if (startAt + offset < OTP_LENGTH) {
          next[startAt + offset] = ch;
        }
      });
      return next;
    });
    const nextFocus = Math.min(startAt + chars.length, OTP_LENGTH - 1);
    inputRefs.current[nextFocus]?.focus();
  };

  const handleDigitKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      setError(null);
      lastAutoSubmittedRef.current = null;
      if (digits[index]) {
        setDigits((prev) => {
          const next = [...prev];
          next[index] = "";
          return next;
        });
      } else if (index > 0) {
        setDigits((prev) => {
          const next = [...prev];
          next[index - 1] = "";
          return next;
        });
        inputRefs.current[index - 1]?.focus();
      }
    } else if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (event.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      event.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitPaste = (index: number, event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const pasted = event.clipboardData.getData("text");
    applyPastedText(pasted, index);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (step === "email") {
      await sendCode();
      return;
    }
    if (!isCodeComplete) {
      setError("Enter all 6 digits from your email.");
      setShakeCount((c) => c + 1);
      const firstEmpty = digits.findIndex((d) => !d);
      if (firstEmpty >= 0) inputRefs.current[firstEmpty]?.focus();
      return;
    }
    await verifyCode(code);
  };

  const handleGoogle = async () => {
    setError(null);
    const { error: err } = await supabase().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (err) setError(friendlyAuthError(err));
  };

  return (
    <div className="relative safe-screen min-h-dvh shrink-0 w-full flex flex-col justify-between bg-[var(--bg-canvas)] text-[var(--ink-primary)] overflow-hidden">
      {/* Subtle top ambient aura */}
      <div
        className="pointer-events-none absolute top-[-180px] left-1/2 -translate-x-1/2 w-full max-w-[640px] h-[320px] rounded-full blur-[110px] opacity-25"
        style={{
          background:
            "radial-gradient(circle, rgba(0, 229, 255, 0.55) 0%, rgba(0, 102, 255, 0.35) 55%, transparent 80%)",
        }}
      />

      {/* Minimal Top Brand Bar */}
      <header className="relative z-10 px-4 sm:px-8 h-14 sm:h-16 shrink-0 flex items-center">
        <div className="flex items-center gap-2.5">
          <AisodLogo size={28} />
          <span className="text-[16.5px] font-semibold tracking-tight text-[var(--ink-primary)]">
            AisodChat
          </span>
        </div>
      </header>

      {/* Centered Auth Card / Flow */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-5 sm:pb-10">
        <div className="w-full max-w-[384px] flex flex-col items-center">
          <AisodLogo size={48} className="mb-5" />

          <h1 className="text-[clamp(22px,7vw,28px)] font-semibold tracking-tight text-center text-[var(--ink-primary)]">
            {step === "choose" ? "Welcome to AisodChat" : step === "email" ? "Continue with email" : "Check your inbox"}
          </h1>
          <p className="mt-1.5 text-[14.5px] text-[var(--ink-muted)] text-center leading-relaxed">
            {step === "choose"
              ? "Sign in or create an account to continue."
              : step === "email"
                ? "We'll email you a 6-digit sign-in code."
                : <>Enter the 6-digit code sent to <strong className="font-medium text-[var(--ink-primary)] block wrap-anywhere">{email}</strong></>}
          </p>

          {step === "choose" ? (
            <div className="mt-8 w-full space-y-3 animate-fade-up">
              {googleEnabled && (
                <button
                  type="button"
                  onClick={handleGoogle}
                  className="w-full h-12 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] transition-colors flex items-center justify-center gap-2.5 text-[14.5px] font-medium text-[var(--ink-primary)] shadow-[0_1px_2px_rgba(15,23,42,0.04)] cursor-pointer"
                >
                  <GoogleIcon size={18} />
                  Continue with Google
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setStep("email");
                  setError(null);
                }}
                className="w-full h-12 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] text-white text-[14.5px] font-medium transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <svg
                  width={17}
                  height={17}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m22 7-10 6L2 7" />
                </svg>
                Continue with email
              </button>
              {error && <p className="text-[13px] text-red-600 font-medium" role="alert">{error}</p>}
            </div>
          ) : (
            <form key={step} onSubmit={handleSubmit} className="mt-7 w-full space-y-4 animate-fade-up">
              {step === "email" ? (
                <div>
                  <label htmlFor="sign-in-email" className="block text-[13px] font-medium mb-1.5">Email</label>
                  <input
                    id="sign-in-email"
                    autoFocus
                    required
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    disabled={Boolean(busy)}
                    className="w-full h-12 px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-faint)] focus:outline-none focus:border-[#0066FF] focus:ring-4 focus:ring-[#0066FF]/15 transition-all"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <div
                    key={shakeCount}
                    role="group"
                    aria-label="6-digit verification code"
                    className={`flex items-center justify-center gap-[clamp(4px,1.75vw,10px)] ${shakeCount > 0 && error ? "animate-otp-shake" : ""}`}
                  >
                    {digits.map((digit, index) => (
                      <React.Fragment key={index}>
                        {index === 3 && (
                          <span
                            aria-hidden="true"
                            className="w-2 h-[2px] rounded-full bg-[var(--border-strong)] shrink-0"
                          />
                        )}
                        <input
                          ref={(el) => {
                            inputRefs.current[index] = el;
                          }}
                          id={index === 0 ? "sign-in-code" : undefined}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={OTP_LENGTH}
                          autoComplete={index === 0 ? "one-time-code" : "off"}
                          aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                          value={digit}
                          disabled={Boolean(busy)}
                          onChange={(e) => handleDigitChange(index, e.target.value)}
                          onKeyDown={(e) => handleDigitKeyDown(index, e)}
                          onPaste={(e) => handleDigitPaste(index, e)}
                          onFocus={(e) => e.currentTarget.select()}
                          className={[
                            "min-w-0 flex-1 max-w-12 h-[clamp(46px,14vw,54px)] sm:w-12 sm:h-[56px] rounded-xl text-center text-[22px] font-semibold tabular-nums",
                            "bg-[var(--bg-elevated)] text-[var(--ink-primary)] caret-[#0066FF]",
                            "border-[1.5px] outline-none shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
                            "disabled:opacity-60 disabled:cursor-wait",
                            error
                              ? "border-red-500/80 ring-4 ring-red-500/12"
                              : digit
                                ? "border-[var(--ink-primary)]/30 bg-[var(--bg-elevated)] focus:border-[#0066FF] focus:ring-4 focus:ring-[#0066FF]/15"
                                : "border-[var(--border-strong)] hover:border-[var(--ink-faint)] focus:border-[#0066FF] focus:ring-4 focus:ring-[#0066FF]/15",
                          ].join(" ")}
                        />
                      </React.Fragment>
                    ))}
                  </div>
                  <div className="flex items-center justify-center pt-1">
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void handlePasteFromClipboard()}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)] px-3 py-2.5 text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <svg
                        width={13}
                        height={13}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <rect width="8" height="4" x="8" y="2" rx="1" ry="1" />
                        <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                      </svg>
                      Paste code
                    </button>
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/20 bg-red-500/[0.06] px-3.5 py-2.5 text-[13px] text-red-600 font-medium text-center"
                >
                  {error}
                </div>
              )}
              {info && (
                <div
                  role="status"
                  className="rounded-xl border border-[#0066FF]/20 bg-[#0066FF]/[0.06] px-3.5 py-2.5 text-[13px] text-[#0066FF] font-medium text-center"
                >
                  {info}
                </div>
              )}

              <button
                type="submit"
                disabled={Boolean(busy) || (step === "code" && !isCodeComplete)}
                className="disabled:opacity-50 disabled:cursor-not-allowed w-full h-12 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] text-white text-[14.5px] font-medium transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                {busy && (
                  <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                )}
                {busy === "send"
                  ? "Sending code…"
                  : busy === "verify"
                    ? "Verifying…"
                    : step === "email"
                      ? "Send code"
                      : "Verify and sign in"}
              </button>

              <div className="pt-1 flex flex-wrap gap-2 items-center justify-between text-[13px] text-[var(--ink-muted)]">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => {
                    setStep(step === "code" ? "email" : "choose");
                    setDigits(EMPTY_DIGITS());
                    lastAutoSubmittedRef.current = null;
                    setError(null);
                    setInfo(null);
                  }}
                  className="hover:text-[var(--ink-primary)] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {step === "code" ? "← Change email" : "← Other options"}
                </button>
                {step === "code" && (
                  <button
                    type="button"
                    disabled={Boolean(busy) || resendCooldown > 0}
                    onClick={() => void sendCode(true)}
                    className="text-[#0066FF] hover:underline font-medium cursor-pointer disabled:opacity-50 disabled:no-underline disabled:cursor-not-allowed"
                  >
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </main>

      {/* Minimal Footer */}
      <footer className="relative z-10 pb-5 px-4 text-center text-[12px] text-[var(--ink-faint)]">
        By continuing, you agree to our{" "}
        <a className="underline underline-offset-2 text-[var(--ink-secondary)]" href="/terms" target="_blank" rel="noopener">Terms</a>{" "}
        and acknowledge our{" "}
        <a className="underline underline-offset-2 text-[var(--ink-secondary)]" href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.
      </footer>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import { AisodLogo } from "./AisodLogo";
import { EyeIcon, EyeOffIcon, GoogleIcon } from "./Icons";
import { supabase } from "@/lib/supabase-client";

function nameFromEmail(email: string) {
  return email
    .split("@")[0]
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

interface AuthScreenProps {
  /** Opened from a password-reset email: ask for a new password */
  recovery?: boolean;
  onRecoveryDone?: () => void;
}

function friendlyAuthError(message: string) {
  if (/invalid login credentials/i.test(message)) return "Wrong email or password.";
  if (/email not confirmed/i.test(message)) return "Confirm your email first — check your inbox for the link we sent.";
  if (/already registered|already been registered/i.test(message)) return "An account with this email already exists. Sign in instead.";
  if (/rate limit|too many/i.test(message)) return "Too many attempts. Wait a minute and try again.";
  if (/provider is not enabled/i.test(message)) return "Google sign-in isn't set up yet. Use email for now.";
  return message;
}

export function AuthScreen({ recovery = false, onRecoveryDone }: AuthScreenProps) {
  const [step, setStep] = useState<"choose" | "email">(recovery ? "email" : "choose");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (recovery) {
      if (password.length < 8) return setError("Use at least 8 characters.");
      setBusy(true);
      const { error: err } = await supabase().auth.updateUser({ password });
      setBusy(false);
      if (err) return setError(friendlyAuthError(err.message));
      onRecoveryDone?.();
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < (mode === "signup" ? 8 : 1)) {
      setError(mode === "signup" ? "Use at least 8 characters for your password." : "Enter your password.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "signup") {
        const displayName = name.trim() || nameFromEmail(trimmedEmail);
        const { data, error: err } = await supabase().auth.signUp({
          email: trimmedEmail,
          password,
          options: { data: { name: displayName }, emailRedirectTo: window.location.origin },
        });
        if (err) return setError(friendlyAuthError(err.message));
        // Supabase hides existing accounts behind an empty identities list
        if (data.user && data.user.identities?.length === 0)
          return setError("An account with this email already exists. Sign in instead.");
        if (!data.session) {
          setInfo(`We sent a confirmation link to ${trimmedEmail}. Open it to finish creating your account.`);
          setMode("signin");
          setPassword("");
        }
        // With a session, the workspace's auth listener signs the user in.
      } else {
        const { error: err } = await supabase().auth.signInWithPassword({ email: trimmedEmail, password });
        if (err) return setError(friendlyAuthError(err.message));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async () => {
    setError(null);
    setInfo(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail.includes("@")) return setError("Type your email above first, then tap “Forgot password?”.");
    setBusy(true);
    const { error: err } = await supabase().auth.resetPasswordForEmail(trimmedEmail, {
      redirectTo: window.location.origin,
    });
    setBusy(false);
    if (err) return setError(friendlyAuthError(err.message));
    setInfo(`If an account exists for ${trimmedEmail}, a password reset link is on its way.`);
  };

  const handleGoogle = async () => {
    setError(null);
    const { error: err } = await supabase().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (err) setError(friendlyAuthError(err.message));
  };

  return (
    <div className="relative min-h-screen w-full flex flex-col justify-between bg-[var(--bg-canvas)] text-[var(--ink-primary)] overflow-hidden">
      {/* Subtle top ambient aura */}
      <div
        className="pointer-events-none absolute top-[-180px] left-1/2 -translate-x-1/2 w-[640px] h-[320px] rounded-full blur-[110px] opacity-25"
        style={{
          background:
            "radial-gradient(circle, rgba(0, 229, 255, 0.55) 0%, rgba(0, 102, 255, 0.35) 55%, transparent 80%)",
        }}
      />

      {/* Minimal Top Brand Bar */}
      <header className="relative z-10 px-6 sm:px-8 h-16 flex items-center">
        <div className="flex items-center gap-2.5">
          <AisodLogo size={28} />
          <span className="text-[16.5px] font-semibold tracking-tight text-[var(--ink-primary)]">
            AisodChat
          </span>
        </div>
      </header>

      {/* Centered Auth Card / Flow */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 pb-10">
        <div className="w-full max-w-[360px] flex flex-col items-center">
          <AisodLogo size={48} className="mb-5" />

          <h1 className="text-[28px] font-semibold tracking-tight text-center text-[var(--ink-primary)]">
            {recovery
              ? "Choose a new password"
              : step === "choose"
              ? "Welcome to AisodChat"
              : mode === "signin"
              ? "Sign in with email"
              : "Create your account"}
          </h1>
          <p className="mt-1.5 text-[14.5px] text-[var(--ink-muted)] text-center">
            {recovery
              ? "Enter a new password for your account."
              : step === "choose"
              ? "Sign in or create an account to continue."
              : mode === "signin"
              ? "Enter your email and password to continue."
              : "Set up your AisodChat account in seconds."}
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
                  setInfo(null);
                }}
                className="w-full h-12 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] [[data-theme=dark]_&]:bg-[#0066FF] [[data-theme=dark]_&]:hover:bg-[#0055DD] text-white text-[14.5px] font-medium transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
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
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="mt-7 w-full space-y-3.5 animate-fade-up"
            >
              {!recovery && mode === "signup" && (
                <div>
                  <label className="block text-[13px] font-medium text-[var(--ink-primary)] mb-1.5">
                    Full name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="w-full h-11 px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[14px] text-[var(--ink-primary)] placeholder:text-[var(--ink-faint)] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-all"
                  />
                </div>
              )}

              {!recovery && (
              <div>
                <label className="block text-[13px] font-medium text-[var(--ink-primary)] mb-1.5">
                  Email
                </label>
                <input
                  autoFocus
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  className="w-full h-11 px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[14px] text-[var(--ink-primary)] placeholder:text-[var(--ink-faint)] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-all"
                />
              </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[13px] font-medium text-[var(--ink-primary)]">
                    {recovery ? "New password" : "Password"}
                  </label>
                  {!recovery && mode === "signin" && (
                    <button
                      type="button"
                      onClick={handleForgot}
                      className="text-[12.5px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    autoComplete={
                      mode === "signin" && !recovery ? "current-password" : "new-password"
                    }
                    className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[14px] text-[var(--ink-primary)] placeholder:text-[var(--ink-faint)] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-faint)] hover:text-[var(--ink-secondary)] cursor-pointer"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </div>
              </div>

              {error && (
                <p className="text-[13px] text-red-600 font-medium">{error}</p>
              )}

              {info && (
                <p className="text-[13px] text-[#0066FF] font-medium" role="status">
                  {info}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="disabled:opacity-60 disabled:cursor-wait w-full h-11 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] [[data-theme=dark]_&]:bg-[#0066FF] [[data-theme=dark]_&]:hover:bg-[#0055DD] text-white text-[14px] font-medium transition-colors cursor-pointer"
              >
                {busy
                  ? "Please wait…"
                  : recovery
                  ? "Save new password"
                  : mode === "signin"
                  ? "Sign in"
                  : "Create account"}
              </button>

              {!recovery && (
              <div className="pt-2 flex items-center justify-between text-[13px] text-[var(--ink-muted)]">
                <button
                  type="button"
                  onClick={() => {
                    setStep("choose");
                    setError(null);
                    setInfo(null);
                  }}
                  className="hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                >
                  ← Other options
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode((m) => (m === "signin" ? "signup" : "signin"));
                    setError(null);
                    setInfo(null);
                  }}
                  className="text-[#0066FF] hover:underline font-medium cursor-pointer"
                >
                  {mode === "signin" ? "Create account" : "Sign in instead"}
                </button>
              </div>
              )}
            </form>
          )}
        </div>
      </main>

      {/* Minimal Footer */}
      <footer className="relative z-10 pb-6 px-6 text-center text-[12px] text-[var(--ink-faint)]">
        By continuing, you agree to our Terms and Privacy Policy.
      </footer>
    </div>
  );
}

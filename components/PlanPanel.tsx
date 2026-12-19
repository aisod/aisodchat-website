"use client";

import { useEffect, useState } from "react";
import { DAILY_LIMITS, type PlanSummary } from "@/lib/plans";
import { authJsonHeaders } from "@/lib/supabase-client";
import type { UserProfile } from "@/lib/types";

const rows = [
  ["messages", "Messages & rewrites"],
  ["images", "Images"],
  ["voice", "Voice replies"],
] as const;

export function PlanPanel({ user }: { user: UserProfile }) {
  const [summary, setSummary] = useState<PlanSummary>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const reload = () => setRefresh((n) => n + 1);
    async function load() {
      try {
        const res = await fetch("/api/billing", {
          headers: await authJsonHeaders(), signal: controller.signal, cache: "no-store",
        });
        if (!res.ok) throw new Error();
        const next: PlanSummary = await res.json();
        if (controller.signal.aborted) return;
        setSummary(next);
        setError("");
        timer = setTimeout(reload, Math.max(1000, Date.parse(next.resetsAt) - Date.now() + 500));
      } catch {
        if (!controller.signal.aborted) setError("Couldn’t load your plan and usage.");
      }
    }
    void load();
    window.addEventListener("focus", reload);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("focus", reload);
    };
  }, [refresh]);

  async function openBilling() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/billing", { method: "POST", headers: await authJsonHeaders() });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error();
      window.location.assign(data.url);
    } catch {
      setError("Couldn’t open Stripe. Please try again.");
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[var(--border-hairline)] overflow-hidden">
      <div className="flex items-center gap-3 bg-[var(--bg-sidebar)] p-4">
        <div className="grid place-items-center size-10 shrink-0 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0055FF] text-white text-sm font-semibold">
          {user.initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold">{user.name}</div>
          <div className="truncate text-[12px] text-[var(--ink-muted)]">{user.email}</div>
        </div>
        {summary && <span className="px-2.5 py-1 rounded-full bg-[var(--bg-active)] text-[#0058d8] text-xs font-semibold">
          Aisod {summary.plan}
        </span>}
      </div>
      {error && <div role="alert" className="text-[13px] px-4 pt-4 text-[var(--ink-secondary)]">
        {error} <button type="button" className="underline cursor-pointer" onClick={() => setRefresh(refresh + 1)}>Refresh</button>
      </div>}
      {!summary && !error && <p role="status" className="p-4 text-sm">Loading usage…</p>}
      {summary && <div className="p-4 space-y-4">
        <div className="flex flex-wrap justify-between gap-1 items-center">
          <h4 className="text-[14px] font-semibold">Daily usage</h4>
          <span className="text-xs text-[var(--ink-muted)]">Resets at {new Date(summary.resetsAt).toLocaleTimeString([], {
            hour: "numeric", minute: "2-digit", timeZoneName: "short",
          })}</span>
        </div>
        {rows.map(([key, label]) => {
          const used = summary.used[key];
          const limit = summary.limits?.[key] ?? DAILY_LIMITS[summary.plan][key];
          return <div key={key} className="space-y-1.5">
            <div className="flex justify-between text-[13px]">
              <span>{label}</span>
              <span className="tabular-nums text-[var(--ink-secondary)]"><strong>{used}</strong> / {limit}</span>
            </div>
            <div role="progressbar" aria-label={label} aria-valuenow={Math.min(used, limit)} aria-valuemax={limit}
              className="h-1.5 rounded-full bg-[var(--border-hairline)] overflow-hidden">
              <div className={used >= limit ? "h-full bg-amber-500" : "h-full rounded-full bg-[#0066ff]"}
                style={{ width: `${Math.min(100, 100 * used / limit)}%` }} />
            </div>
          </div>;
        })}
        <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
          Each variation, edit or upscale counts as one image. Voice previews use a voice reply.
          Requests count once accepted, even if stopped or unsuccessful.
          {summary.preview && " Local preview resets on server restart."}
        </p>
        {(summary.canManage || summary.plan === "Free") && (
          <div className="border-t border-[var(--border-hairline)] pt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex-1 min-w-[160px]">
              <h4 className="text-[13px] font-semibold">{summary.canManage ? "Subscription" : "Aisod Pro"}</h4>
              <p className="mt-1 text-xs text-[var(--ink-secondary)] leading-relaxed">
                {summary.canManage ? "Manage payments or cancel through Stripe." :
                  `${DAILY_LIMITS.Pro.messages} messages, ${DAILY_LIMITS.Pro.images} images and ${DAILY_LIMITS.Pro.voice} voice replies a day. ${summary.canUpgrade ? "Review pricing on Stripe." : "Upgrades aren’t available yet."}`}
              </p>
            </div>
            {(summary.canUpgrade || summary.canManage) && (
              <button type="button" disabled={busy} onClick={openBilling}
                className="rounded-xl bg-[#005ce6] hover:bg-[#004bcc] cursor-pointer text-white text-[13px] font-medium px-4 py-2 disabled:opacity-60">
                {busy ? "Opening…" : summary.canManage ? "Manage billing" : "Upgrade to Pro"}
              </button>
            )}
          </div>
        )}
      </div>}
      <div className="px-4 py-3 flex gap-4 border-t border-[var(--border-hairline)] text-xs text-[var(--ink-secondary)]">
        <a href="/terms" target="_blank" rel="noopener" className="hover:underline">Terms of Service</a>
        <a href="/privacy" target="_blank" rel="noopener" className="hover:underline">Privacy Policy</a>
      </div>
    </section>
  );
}

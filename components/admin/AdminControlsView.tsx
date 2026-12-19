"use client";

import React from "react";
import { DAILY_LIMITS, type Metric, type Plan } from "@/lib/plans";
import type {
  AdminOverviewData,
  AdminTab,
  AppConfig,
  GroupedErrorRow,
} from "./admin-types";

export interface ControlsDraft {
  signupsEnabled: boolean;
  imagesEnabled: boolean;
  abliteratedEnabled: boolean;
  bannerEnabled: boolean;
  maintenanceBanner: string;
  limits: Record<Plan, Record<Metric, number>>;
}

interface AdminControlsViewProps {
  config: AppConfig | null;
  draft: ControlsDraft;
  onChangeDraft: (next: ControlsDraft) => void;
  onToggleInstant: (field: "signupsEnabled" | "imagesEnabled" | "abliteratedEnabled", nextVal: boolean) => void;
  saving: boolean;
  dirty: boolean;
  onSave: () => void;
  onResetDefaults: () => void;
  modelRouting: AdminOverviewData["modelRouting"];
  groupedErrors: GroupedErrorRow[];
  onNavigate: (tab: AdminTab) => void;
}

const LIMIT_ROWS: Array<{ key: Metric; label: string }> = [
  { key: "messages", label: "Messages & Canvas rewrites" },
  { key: "images", label: "Images, edits, upscales & Remove BG" },
  { key: "voice", label: "Voice replies (TTS)" },
  { key: "titles", label: "Auto chat titles" },
];

function Switch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
        checked ? "bg-[#0066ff]" : "bg-[#cbd5e1]"
      }`}
    >
      <span
        className={`inline-block size-5 rounded-full bg-white shadow-sm transition-transform ${
          checked ? "translate-x-[22px]" : "translate-x-[2px]"
        }`}
      />
    </button>
  );
}

export function AdminControlsView({
  config,
  draft,
  onChangeDraft,
  onToggleInstant,
  saving,
  dirty,
  onSave,
  onResetDefaults,
  modelRouting,
  groupedErrors,
  onNavigate,
}: AdminControlsViewProps) {
  function setLimit(plan: Plan, key: Metric, raw: string) {
    const parsed = Math.max(1, Math.min(100_000, Math.round(Number(raw) || 0)));
    onChangeDraft({
      ...draft,
      limits: {
        ...draft.limits,
        [plan]: {
          ...draft.limits[plan],
          [key]: parsed,
        },
      },
    });
  }

  return (
    <div className="space-y-5">
      {/* Section Header */}
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748b] mb-3">
          Live Feature Switches (Instant — No Redeploy)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          <div className="rounded-2xl border border-[#e6ebf2] bg-white p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-[#0f172a]">New Signups</div>
              <div className="text-[12px] text-[#64748b] mt-0.5 truncate">Email OTP &amp; Google</div>
            </div>
            <Switch
              checked={draft.signupsEnabled}
              label="Toggle New Signups"
              disabled={saving}
              onChange={(val) => onToggleInstant("signupsEnabled", val)}
            />
          </div>

          <div className="rounded-2xl border border-[#e6ebf2] bg-white p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-[#0f172a]">Image Generation</div>
              <div className="text-[12px] text-[#64748b] mt-0.5 truncate">Generate, Edit, Remove BG</div>
            </div>
            <Switch
              checked={draft.imagesEnabled}
              label="Toggle Image Generation"
              disabled={saving}
              onChange={(val) => onToggleInstant("imagesEnabled", val)}
            />
          </div>

          <div className="rounded-2xl border border-[#e6ebf2] bg-white p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-[#0f172a]">3A Abliterated</div>
              <div className="text-[12px] text-[#64748b] mt-0.5 truncate">Unfiltered chat &amp; Seedream</div>
            </div>
            <Switch
              checked={draft.abliteratedEnabled}
              label="Toggle 3A Abliterated"
              disabled={saving}
              onChange={(val) => onToggleInstant("abliteratedEnabled", val)}
            />
          </div>

          <div className="rounded-2xl border border-[#e6ebf2] bg-white p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-[#0f172a]">Maintenance Banner</div>
              <div className="text-[12px] text-[#64748b] mt-0.5 truncate">
                {draft.bannerEnabled ? "Visible · Top notice bar" : "Off · Top notice bar"}
              </div>
            </div>
            <Switch
              checked={draft.bannerEnabled}
              label="Toggle Maintenance Banner"
              disabled={saving}
              onChange={(val) =>
                onChangeDraft({
                  ...draft,
                  bannerEnabled: val,
                  maintenanceBanner: val
                    ? draft.maintenanceBanner || "Scheduled maintenance tonight at 02:00 UTC."
                    : "",
                })
              }
            />
          </div>
        </div>

        {/* Inline Maintenance Banner Editor */}
        {draft.bannerEnabled && (
          <div className="mt-3 rounded-2xl border border-[#bfdbfe] bg-[#eaf2ff]/60 p-4 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[240px]">
              <label
                htmlFor="maintenance-banner-input"
                className="block text-[12px] font-semibold text-[#0058d8] mb-1"
              >
                Banner Message (shown to all signed-in AisodChat users)
              </label>
              <input
                id="maintenance-banner-input"
                type="text"
                maxLength={280}
                value={draft.maintenanceBanner}
                onChange={(e) =>
                  onChangeDraft({ ...draft, maintenanceBanner: e.target.value })
                }
                placeholder="e.g. Image generation is recovering after an upstream outage."
                className="w-full h-9 px-3 rounded-xl border border-[#bfdbfe] bg-white text-[13px] text-[#0f172a] focus:outline-none focus:border-[#0066ff]"
              />
            </div>
            <button
              type="button"
              disabled={saving || !dirty}
              onClick={onSave}
              className="h-9 px-4 rounded-xl bg-[#0066ff] hover:bg-[#0055dd] text-white text-[12.5px] font-semibold disabled:opacity-50 cursor-pointer self-end"
            >
              {saving ? "Saving…" : "Publish Banner"}
            </button>
          </div>
        )}
      </div>

      {/* Free & Pro Daily Limits */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Free Plan */}
        <section className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
          <div className="flex items-start justify-between gap-2 pb-4 border-b border-[#edf1f7]">
            <div>
              <h2 className="text-[15.5px] font-semibold text-[#0f172a]">Free Plan Daily Limits</h2>
              <p className="text-[12.5px] text-[#64748b] mt-0.5">
                Resets at 00:00 UTC · Default {DAILY_LIMITS.Free.messages} msg / {DAILY_LIMITS.Free.images} img
              </p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#f3f6fa] text-[#475569]">
              Free
            </span>
          </div>

          <div className="divide-y divide-[#edf1f7]">
            {LIMIT_ROWS.map((row) => (
              <div key={row.key} className="py-3.5 flex items-center justify-between gap-4">
                <label
                  htmlFor={`limit-free-${row.key}`}
                  className="text-[13.5px] font-medium text-[#0f172a]"
                >
                  {row.label}
                </label>
                <input
                  id={`limit-free-${row.key}`}
                  type="number"
                  min={1}
                  max={100000}
                  value={draft.limits.Free[row.key]}
                  onChange={(e) => setLimit("Free", row.key, e.target.value)}
                  className="w-24 h-9 px-3 rounded-xl border border-[#d5dde8] bg-[#f8fafc] focus:bg-white text-center text-[13.5px] font-semibold text-[#0f172a] tabular-nums focus:outline-none focus:border-[#0066ff]"
                />
              </div>
            ))}
          </div>
        </section>

        {/* Pro Plan */}
        <section className="rounded-2xl border border-[#bfdbfe] bg-white p-5 shadow-[0_2px_10px_-6px_rgba(0,102,255,0.12)]">
          <div className="flex items-start justify-between gap-2 pb-4 border-b border-[#edf1f7]">
            <div>
              <h2 className="text-[15.5px] font-semibold text-[#0f172a]">Aisod Pro Daily Limits</h2>
              <p className="text-[12.5px] text-[#64748b] mt-0.5">
                Stripe &amp; Comped Pro · Default {DAILY_LIMITS.Pro.messages} msg / {DAILY_LIMITS.Pro.images} img
              </p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#eaf2ff] text-[#0058d8]">
              Pro
            </span>
          </div>

          <div className="divide-y divide-[#edf1f7]">
            {LIMIT_ROWS.map((row) => (
              <div key={row.key} className="py-3.5 flex items-center justify-between gap-4">
                <label
                  htmlFor={`limit-pro-${row.key}`}
                  className="text-[13.5px] font-medium text-[#0f172a]"
                >
                  {row.label}
                </label>
                <input
                  id={`limit-pro-${row.key}`}
                  type="number"
                  min={1}
                  max={100000}
                  value={draft.limits.Pro[row.key]}
                  onChange={(e) => setLimit("Pro", row.key, e.target.value)}
                  className="w-24 h-9 px-3 rounded-xl border border-[#93c5fd] bg-[#f8fbff] focus:bg-white text-center text-[13.5px] font-semibold text-[#0058d8] tabular-nums focus:outline-none focus:border-[#0066ff]"
                />
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Dirty / Persistence Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-[#e6ebf2] bg-[#f8fafc] text-[12.5px]">
        <div className="text-[#475569]">
          {config?.persisted ? (
            <span>
              Persisted in <code className="font-mono text-[11.5px]">app_config</code>
              {config.updatedBy ? ` · Last updated by ${config.updatedBy}` : ""}
            </span>
          ) : (
            <span>
              Active in server memory (<code className="font-mono text-[11.5px]">app_config</code> migration pending — apply migration to persist across restarts)
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onResetDefaults}
            className="h-8 px-3 rounded-lg border border-[#d5dde8] bg-white hover:bg-[#f3f6fa] text-[#475569] font-medium cursor-pointer"
          >
            Reset defaults
          </button>
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={onSave}
            className="h-8 px-3.5 rounded-lg bg-[#0066ff] hover:bg-[#0055dd] text-white font-semibold disabled:opacity-45 cursor-pointer"
          >
            {saving ? "Saving…" : dirty ? "Save Changes" : "Saved"}
          </button>
        </div>
      </div>

      {/* Bottom Row: Active Venice Model Routing + Recent System Errors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <h2 className="text-[15.5px] font-semibold text-[#0f172a]">Active Venice Model Routing</h2>
            <span className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#ecfdf5] text-[#059669]">
              Synced
            </span>
          </div>
          <div className="space-y-2">
            {modelRouting.map((r) => (
              <div
                key={r.slot}
                className="px-3.5 py-2.5 rounded-xl bg-[#f8fafc] border border-[#edf1f7] flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-[13px] font-semibold text-[#0f172a]">{r.slot}</span>
                <code
                  className={`text-[12px] font-mono ${
                    r.tier === "standard" ? "text-[#0058d8]" : "text-[#475569]"
                  }`}
                >
                  {r.model}
                </code>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <h2 className="text-[15.5px] font-semibold text-[#0f172a]">
              Recent System Errors (aisod_error)
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("health")}
              className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#fffbeb] text-[#b45309] hover:bg-[#fef3c7] cursor-pointer"
            >
              View all
            </button>
          </div>
          {groupedErrors.length === 0 ? (
            <div className="rounded-xl bg-[#f8fafc] border border-[#edf1f7] px-4 py-8 text-center">
              <div className="text-[13.5px] font-semibold text-[#0f172a]">0 recent errors</div>
              <p className="text-[12.5px] text-[#64748b] mt-1">
                Venice, Supabase, Stripe, and Resend are reporting cleanly.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {groupedErrors.slice(0, 5).map((e) => (
                <button
                  key={`${e.area}-${e.operation}-${e.kind}-${e.status ?? ""}`}
                  type="button"
                  onClick={() => onNavigate("health")}
                  className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#f8fafc] border border-[#edf1f7] hover:bg-[#f3f6fa] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[12.5px] font-semibold text-[#0f172a] truncate">
                      {e.area}.{e.operation}
                      {e.status ? ` · HTTP ${e.status}` : ""}
                    </div>
                    <div className="text-[12px] text-[#64748b] truncate mt-0.5">{e.kind}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11.5px] font-semibold tabular-nums shrink-0 ${
                      e.count >= 5
                        ? "bg-[#fffbeb] text-[#b45309] border border-[#fde68a]"
                        : "bg-[#eaf2ff] text-[#0058d8]"
                    }`}
                  >
                    {e.count}×
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

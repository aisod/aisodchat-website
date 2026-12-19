"use client";

import React, { useState } from "react";
import {
  fmtCurrencyCents,
  fmtNumber,
  fmtUsd,
  type AdminOverviewData,
  type AdminTab,
} from "./admin-types";

interface AdminOverviewViewProps {
  data: AdminOverviewData | null;
  loading: boolean;
  onNavigate: (tab: AdminTab) => void;
}

export function AdminOverviewView({ data, loading, onNavigate }: AdminOverviewViewProps) {
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  if (!data && loading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[116px] rounded-2xl bg-[#f3f6fa] border border-[#e6ebf2]" />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4">
          <div className="h-[420px] rounded-2xl bg-[#f3f6fa] border border-[#e6ebf2]" />
          <div className="space-y-4">
            <div className="h-[220px] rounded-2xl bg-[#f3f6fa] border border-[#e6ebf2]" />
            <div className="h-[184px] rounded-2xl bg-[#f3f6fa] border border-[#e6ebf2]" />
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-[#e6ebf2] bg-white p-8 text-center text-[14px] text-[#475569]">
        Couldn&apos;t load overview metrics. Click Refresh to try again.
      </div>
    );
  }

  const { kpis, dailySeries, modelSplit, health, alerts, pendingMigrations } = data;
  const healthyCount = health.filter((h) => h.status === "operational").length;
  const healthPct = health.length ? Math.round((healthyCount / health.length) * 100) : 100;

  // Compute clean chart ceiling
  const rawMax = Math.max(
    10,
    ...dailySeries.map((d) => Math.max(d.messages, d.images, d.voice))
  );
  const niceStep =
    rawMax <= 30 ? 10 : rawMax <= 150 ? 50 : rawMax <= 600 ? 200 : rawMax <= 3000 ? 1000 : 3000;
  const chartMax = Math.ceil(rawMax / niceStep) * niceStep;
  const yTicks = [chartMax, Math.round((chartMax * 2) / 3), Math.round(chartMax / 3), 0];

  const activeHover = hoveredDay ? dailySeries.find((d) => d.day === hoveredDay) ?? null : null;

  const estMarginPct =
    kpis.mrrCents > 0
      ? Math.max(0, Math.min(99, Math.round(((kpis.mrrCents / 100 - kpis.estCostMtdUsd) / (kpis.mrrCents / 100)) * 100)))
      : null;

  const imageSharePct =
    kpis.estCostTodayUsd > 0
      ? Math.min(100, Math.round(((kpis.todayByMetric.images * 0.025) / kpis.estCostTodayUsd) * 100))
      : 0;

  const fmtTick = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : String(n));

  return (
    <div className="space-y-5">
      {pendingMigrations.length > 0 && (
        <div className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[#92400e]">
              Pending Supabase migrations ({pendingMigrations.length})
            </div>
            <p className="text-[12.5px] text-[#a16207] mt-0.5">
              Running with safe fallbacks until applied:{" "}
              <span className="font-mono text-[11.5px]">{pendingMigrations.join(", ")}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("health")}
            className="h-8 px-3 rounded-lg bg-white border border-[#f59e0b]/40 text-[12.5px] font-medium text-[#92400e] hover:bg-[#fef3c7] transition-colors cursor-pointer shrink-0"
          >
            View details
          </button>
        </div>
      )}

      {/* 4 Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate("users")}
          className="text-left rounded-2xl border border-[#e6ebf2] bg-white p-5 hover:border-[#d5dde8] hover:shadow-[0_4px_14px_-6px_rgba(15,23,42,0.08)] transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#475569] truncate">Active Users (24h)</span>
            <span className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#ecfdf5] text-[#059669] whitespace-nowrap shrink-0">
              +{kpis.newUsersToday} today
            </span>
          </div>
          <div className="mt-2 text-[30px] leading-tight font-bold tracking-tight text-[#0f172a] tabular-nums">
            {fmtNumber(kpis.activeUsers24h)}
          </div>
          <div className="mt-2 text-[12.5px] text-[#64748b]">
            {fmtNumber(kpis.totalUsers)} total · {kpis.suspendedUsers} suspended
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("billing")}
          className="text-left rounded-2xl border border-[#e6ebf2] bg-white p-5 hover:border-[#d5dde8] hover:shadow-[0_4px_14px_-6px_rgba(15,23,42,0.08)] transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#475569] truncate">Monthly Revenue</span>
            <span className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#ecfdf5] text-[#059669] whitespace-nowrap shrink-0">
              {kpis.conversionPct}% Pro
            </span>
          </div>
          <div className="mt-2 text-[30px] leading-tight font-bold tracking-tight text-[#0f172a] tabular-nums">
            {fmtCurrencyCents(kpis.mrrCents)}
          </div>
          <div className="mt-2 text-[12.5px] text-[#64748b]">
            {fmtNumber(kpis.proUsers)} Pro ({kpis.compProUsers} comped)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("controls")}
          className="text-left rounded-2xl border border-[#e6ebf2] bg-white p-5 hover:border-[#d5dde8] hover:shadow-[0_4px_14px_-6px_rgba(15,23,42,0.08)] transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#475569] truncate">AI Usage Today</span>
            <span className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#eaf2ff] text-[#0058d8] whitespace-nowrap shrink-0">
              Live
            </span>
          </div>
          <div className="mt-2 text-[30px] leading-tight font-bold tracking-tight text-[#0f172a] tabular-nums">
            {fmtNumber(kpis.requestsToday)}
          </div>
          <div className="mt-2 text-[12.5px] text-[#64748b] tabular-nums">
            {fmtNumber(kpis.todayByMetric.messages)} chat · {fmtNumber(kpis.todayByMetric.images)} img ·{" "}
            {fmtNumber(kpis.todayByMetric.voice)} voice
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("controls")}
          className="text-left rounded-2xl border border-[#e6ebf2] bg-white p-5 hover:border-[#d5dde8] hover:shadow-[0_4px_14px_-6px_rgba(15,23,42,0.08)] transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#475569] truncate">Est. Venice Cost (MTD)</span>
            <span className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#ecfdf5] text-[#059669] whitespace-nowrap shrink-0">
              {estMarginPct !== null ? `${estMarginPct}% margin` : "Tracking"}
            </span>
          </div>
          <div className="mt-2 text-[30px] leading-tight font-bold tracking-tight text-[#0f172a] tabular-nums">
            {fmtUsd(kpis.estCostMtdUsd)}
          </div>
          <div className="mt-2 text-[12.5px] text-[#64748b] tabular-nums">
            {fmtUsd(kpis.estCostTodayUsd)} today
            {imageSharePct > 0 ? ` · Images ${imageSharePct}% of spend` : " · UTC billing day"}
          </div>
        </button>
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4 items-start">
        {/* Left Column: Chart + Model Split */}
        <div className="space-y-4 min-w-0">
          {/* Daily AI Requests Chart */}
          <section className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15.5px] font-semibold text-[#0f172a]">
                  Daily AI Requests by Feature
                </h2>
                <p className="text-[12.5px] text-[#64748b] mt-0.5">
                  Accepted requests counted by{" "}
                  <code className="font-mono text-[11.5px] bg-[#f3f6fa] px-1.5 py-0.5 rounded text-[#475569]">
                    ai_usage
                  </code>{" "}
                  (UTC days)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3.5 text-[12px] text-[#475569]">
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-[#0066ff]" />
                  Chat &amp; Rewrites
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-[#00c8ff]" />
                  Images &amp; Edits
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-[#94a3b8]" />
                  Voice TTS
                </span>
              </div>
            </div>

            {/* Interactive SVG Grouped Bar Chart */}
            <div className="mt-6 relative">
              {activeHover && (
                <div className="mb-3 inline-flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-xl bg-[#f6f8fb] border border-[#e6ebf2] text-[12px] text-[#0f172a] tabular-nums">
                  <span className="font-semibold">{activeHover.day}</span>
                  <span className="text-[#0058d8]">Chat: {fmtNumber(activeHover.messages)}</span>
                  <span className="text-[#0284c7]">Images: {fmtNumber(activeHover.images)}</span>
                  <span className="text-[#64748b]">Voice: {fmtNumber(activeHover.voice)}</span>
                </div>
              )}

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox="0 0 680 245"
                  className="w-full min-w-[460px] h-auto select-none"
                  role="img"
                  aria-label="Daily AI requests bar chart for the last 7 days"
                >
                  {/* Horizontal gridlines & Y ticks */}
                  {yTicks.map((tick, idx) => {
                    const y = 20 + idx * 62;
                    return (
                      <g key={tick + "-" + idx}>
                        <line
                          x1="44"
                          y1={y}
                          x2="664"
                          y2={y}
                          stroke="#edf1f7"
                          strokeWidth="1"
                        />
                        <text
                          x="34"
                          y={y + 4}
                          textAnchor="end"
                          fill="#94a3b8"
                          fontSize="11"
                          fontFamily="var(--font-geist-sans), sans-serif"
                        >
                          {fmtTick(tick)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Grouped bars per day */}
                  {dailySeries.map((pt, idx) => {
                    const slotWidth = 610 / Math.max(1, dailySeries.length);
                    const centerX = 52 + idx * slotWidth + slotWidth / 2;
                    const baseY = 206;
                    const maxH = 186;
                    const hMsg = pt.messages > 0 ? Math.max(6, (pt.messages / chartMax) * maxH) : 3;
                    const hImg = pt.images > 0 ? Math.max(6, (pt.images / chartMax) * maxH) : 3;
                    const hVoi = pt.voice > 0 ? Math.max(6, (pt.voice / chartMax) * maxH) : 3;
                    const isHover = hoveredDay === pt.day;

                    return (
                      <g
                        key={pt.day}
                        onMouseEnter={() => setHoveredDay(pt.day)}
                        onMouseLeave={() => setHoveredDay(null)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={centerX - 36}
                          y={14}
                          width={72}
                          height={216}
                          rx={10}
                          fill={isHover ? "#f6f8fb" : "transparent"}
                        />
                        <rect
                          x={centerX - 24}
                          y={baseY - hMsg}
                          width={14}
                          height={hMsg}
                          rx={5}
                          fill={pt.messages > 0 ? "#0066ff" : "#e6ebf2"}
                        />
                        <rect
                          x={centerX - 6}
                          y={baseY - hImg}
                          width={14}
                          height={hImg}
                          rx={5}
                          fill={pt.images > 0 ? "#00c8ff" : "#e6ebf2"}
                        />
                        <rect
                          x={centerX + 12}
                          y={baseY - hVoi}
                          width={14}
                          height={hVoi}
                          rx={5}
                          fill={pt.voice > 0 ? "#94a3b8" : "#e6ebf2"}
                        />
                        <text
                          x={centerX}
                          y={230}
                          textAnchor="middle"
                          fill={isHover ? "#0f172a" : "#64748b"}
                          fontWeight={isHover ? 600 : 500}
                          fontSize="12"
                          fontFamily="var(--font-geist-sans), sans-serif"
                        >
                          {pt.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          </section>

          {/* Model Split Card */}
          <section className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15.5px] font-semibold text-[#0f172a]">Model Split</h2>
              <span className="text-[12px] text-[#64748b]">Standard vs Abliterated</span>
            </div>

            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <div className="flex items-center justify-between text-[12.5px] mb-2">
                  <span className="font-semibold text-[#0f172a]">Chat Threads</span>
                  <span className="text-[#475569] tabular-nums">
                    {modelSplit.standardPct}% Aisod 3A · {modelSplit.abliteratedPct}% Abliterated
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#e6ebf2] overflow-hidden flex">
                  <div
                    className="h-full bg-[#0066ff] transition-all"
                    style={{ width: `${modelSplit.standardPct}%` }}
                  />
                  <div
                    className="h-full bg-[#334155] transition-all"
                    style={{ width: `${modelSplit.abliteratedPct}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-[#64748b]">
                  <span>deepseek-v4-1-flash</span>
                  <span>abliterated-flash-v2</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[12.5px] mb-2">
                  <span className="font-semibold text-[#0f172a]">Image Routing</span>
                  <span className="text-[#475569] tabular-nums">
                    {data.config.imagesEnabled ? "Active" : "Paused"} ·{" "}
                    {data.config.abliteratedEnabled ? "Seedream On" : "Seedream Off"}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#e6ebf2] overflow-hidden flex">
                  <div
                    className="h-full bg-[#00c8ff] transition-all"
                    style={{ width: `${modelSplit.standardPct}%` }}
                  />
                  <div
                    className="h-full bg-[#0284c7] transition-all"
                    style={{ width: `${modelSplit.abliteratedPct}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-[#64748b]">
                  <span>flux-3-1-image / edit</span>
                  <span>seedream-v5-5 / edit</span>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Service Health + Needs Attention */}
        <div className="space-y-4">
          <section className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <h2 className="text-[15.5px] font-semibold text-[#0f172a]">Service Health</h2>
              <button
                type="button"
                onClick={() => onNavigate("health")}
                className={`px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                  healthPct === 100
                    ? "bg-[#ecfdf5] text-[#059669]"
                    : "bg-[#fffbeb] text-[#b45309]"
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    healthPct === 100 ? "bg-[#10b981]" : "bg-[#f59e0b]"
                  }`}
                />
                {healthPct}% ready
              </button>
            </div>

            <div className="space-y-2">
              {health.map((item) => {
                const isDegraded = item.status === "degraded";
                const isUnconf = item.status === "unconfigured";
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate("health")}
                    className={`w-full text-left px-3 py-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      isDegraded
                        ? "bg-[#fffbeb] border-[#fde68a] hover:bg-[#fef3c7]/70"
                        : "bg-[#f8fafc] border-[#edf1f7] hover:bg-[#f3f6fa]"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`size-2 rounded-full shrink-0 ${
                          isDegraded
                            ? "bg-[#f59e0b]"
                            : isUnconf
                            ? "bg-[#94a3b8]"
                            : "bg-[#10b981]"
                        }`}
                      />
                      <span className="text-[13px] font-medium text-[#0f172a] truncate">
                        {item.name}
                      </span>
                    </span>
                    <span
                      className={`text-[12px] shrink-0 tabular-nums ${
                        isDegraded ? "text-[#b45309] font-medium" : "text-[#64748b]"
                      }`}
                    >
                      {item.detail}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <h2 className="text-[15.5px] font-semibold text-[#0f172a]">Needs Attention</h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#f3f6fa] text-[#475569]">
                {alerts.length} {alerts.length === 1 ? "item" : "items"}
              </span>
            </div>

            <div className="space-y-2.5">
              {alerts.map((alert, i) => {
                const style =
                  alert.severity === "error"
                    ? "bg-[#fef2f2] border-[#fecaca] text-[#991b1b] hover:bg-[#fee2e2]/70"
                    : alert.severity === "warn"
                    ? "bg-[#fffbeb] border-[#fde68a] text-[#92400e] hover:bg-[#fef3c7]/70"
                    : "bg-[#f8fafc] border-[#e6ebf2] text-[#0f172a] hover:bg-[#f3f6fa]";
                return (
                  <button
                    key={alert.title + i}
                    type="button"
                    onClick={() => onNavigate((alert.tab as AdminTab) || "overview")}
                    className={`w-full text-left px-3.5 py-3 rounded-xl border transition-colors cursor-pointer ${style}`}
                  >
                    <div className="text-[13px] font-semibold leading-snug">{alert.title}</div>
                    <div className="text-[12px] opacity-80 mt-0.5 leading-relaxed">
                      {alert.detail}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

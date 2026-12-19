"use client";

import React, { useMemo, useState } from "react";
import {
  fmtBytes,
  fmtJoinDate,
  fmtNumber,
  fmtRelative,
  type AdminUserRow,
  type AdminUsersPayload,
} from "./admin-types";

interface AdminUsersViewProps {
  data: AdminUsersPayload | null;
  loading: boolean;
  currentAdminId: string;
  selectedUserId: string | null;
  onSelectUser: (id: string) => void;
  onRunAction: (
    userId: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) => Promise<boolean>;
  compModalOpen: boolean;
  onCloseCompModal: () => void;
  onOpenCompModal: (userId?: string) => void;
}

type FilterKey = "all" | "pro" | "free" | "quota" | "suspended";

export function AdminUsersView({
  data,
  loading,
  currentAdminId,
  selectedUserId,
  onSelectUser,
  onRunAction,
  compModalOpen,
  onCloseCompModal,
  onOpenCompModal,
}: AdminUsersViewProps) {
  const [filter, setFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmSuspend, setConfirmSuspend] = useState(false);
  const [compDays, setCompDays] = useState<number | "forever">(30);
  const [compTargetId, setCompTargetId] = useState<string>("");

  const users = useMemo(() => data?.users ?? [], [data]);
  const limits = data?.limits;

  const isAtQuota = useMemo(() => {
    return (u: AdminUserRow) => {
      if (!limits) return false;
      const lim = limits[u.plan];
      return (
        u.todayUsage.messages >= lim.messages ||
        u.todayUsage.images >= lim.images ||
        u.todayUsage.voice >= lim.voice
      );
    };
  }, [limits]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === "pro" && u.plan !== "Pro") return false;
      if (filter === "free" && u.plan !== "Free") return false;
      if (filter === "quota" && !isAtQuota(u)) return false;
      if (filter === "suspended" && !u.suspended) return false;
      if (q) {
        const hay = `${u.email} ${u.name} ${u.id} ${u.stripeCustomerId ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, filter, query, isAtQuota]);

  const selected = useMemo(
    () => users.find((u) => u.id === selectedUserId) ?? filtered[0] ?? users[0] ?? null,
    [users, selectedUserId, filtered]
  );

  const selectedLimits = selected && limits ? limits[selected.plan] : null;
  const isSelf = selected?.id === currentAdminId;

  const effectiveCompUserId = compTargetId || selected?.id || users[0]?.id || "";
  const effectiveCompUser = users.find((u) => u.id === effectiveCompUserId) ?? null;

  async function exec(key: string, userId: string, body: Record<string, unknown>, msg: string) {
    setBusyAction(key);
    try {
      await onRunAction(userId, body, msg);
      setConfirmSuspend(false);
    } finally {
      setBusyAction(null);
    }
  }

  if (!data && loading) {
    return (
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4 animate-pulse">
        <div className="h-[540px] rounded-2xl bg-[#f3f6fa] border border-[#e6ebf2]" />
        <div className="h-[540px] rounded-2xl bg-[#f3f6fa] border border-[#e6ebf2]" />
      </div>
    );
  }

  const filterPills: Array<{ key: FilterKey; label: string; count: number }> = [
    { key: "all", label: "All", count: data?.counts.all ?? 0 },
    { key: "pro", label: "Pro", count: data?.counts.pro ?? 0 },
    { key: "free", label: "Free", count: data?.counts.free ?? 0 },
    { key: "quota", label: "At Quota", count: data?.counts.quota ?? 0 },
    { key: "suspended", label: "Suspended", count: data?.counts.suspended ?? 0 },
  ];

  return (
    <>
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4 items-start">
        {/* Left Users Table Card */}
        <section className="rounded-2xl border border-[#e6ebf2] bg-white overflow-hidden min-w-0">
          {/* Filters + Search */}
          <div className="p-4 border-b border-[#e6ebf2] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {filterPills.map((p) => {
                const active = filter === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setFilter(p.key)}
                    className={`h-8 px-3 rounded-full text-[12.5px] font-medium transition-colors cursor-pointer tabular-nums ${
                      active
                        ? "bg-[#eaf2ff] text-[#0058d8] font-semibold"
                        : "bg-[#f3f6fa] text-[#475569] hover:bg-[#edf1f7]"
                    }`}
                  >
                    {p.label} · {fmtNumber(p.count)}
                  </button>
                );
              })}
            </div>

            <div className="relative flex-1 min-w-[200px] max-w-[260px]">
              <svg
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94a3b8] pointer-events-none"
                width={14}
                height={14}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter email or ID..."
                aria-label="Filter users by email or ID"
                className="w-full h-8 pl-8 pr-3 rounded-xl bg-[#f6f8fb] border border-[#e6ebf2] text-[13px] text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:border-[#0066ff] focus:bg-white transition-colors"
              />
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[660px]">
              <thead>
                <tr className="border-b border-[#e6ebf2] text-[11px] font-semibold uppercase tracking-wider text-[#64748b] bg-[#fafbfd]">
                  <th className="py-2.5 pl-4 pr-3">Account</th>
                  <th className="py-2.5 px-3">Plan</th>
                  <th className="py-2.5 px-3">Messages Today</th>
                  <th className="py-2.5 px-3">Images Today</th>
                  <th className="py-2.5 px-3">Storage</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1f7]">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-[13.5px] text-[#64748b]">
                      No accounts match this filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((u) => {
                    const rowLim = limits?.[u.plan];
                    const msgMax = rowLim?.messages ?? 30;
                    const imgMax = rowLim?.images ?? 4;
                    const msgPct = Math.min(100, (u.todayUsage.messages / Math.max(1, msgMax)) * 100);
                    const imgPct = Math.min(100, (u.todayUsage.images / Math.max(1, imgMax)) * 100);
                    const imgAtMax = u.todayUsage.images >= imgMax;
                    const isSelected = selected?.id === u.id;

                    return (
                      <tr
                        key={u.id}
                        onClick={() => {
                          onSelectUser(u.id);
                          setConfirmSuspend(false);
                        }}
                        className={`transition-colors cursor-pointer ${
                          isSelected ? "bg-[#eaf2ff]/65" : "hover:bg-[#f8fafc]"
                        }`}
                      >
                        <td className="py-3 pl-4 pr-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`size-9 rounded-full shrink-0 flex items-center justify-center text-[12px] font-semibold ${
                                u.suspended
                                  ? "bg-[#fef2f2] text-[#dc2626] border border-[#fecaca]"
                                  : u.plan === "Pro"
                                  ? "bg-gradient-to-br from-[#00C6FF] to-[#0055FF] text-white"
                                  : "bg-[#f3f6fa] text-[#475569] border border-[#e6ebf2]"
                              }`}
                            >
                              {u.initials}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-semibold text-[#0f172a] truncate flex items-center gap-1.5">
                                <span className="truncate">{u.name}</span>
                                {u.isAdmin && (
                                  <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-[#eaf2ff] text-[#0058d8]">
                                    Admin
                                  </span>
                                )}
                              </div>
                              <div className="text-[12px] text-[#64748b] truncate">{u.email}</div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          {u.suspended ? (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#fef2f2] text-[#dc2626] border border-[#fecaca]">
                              Suspended
                            </span>
                          ) : u.planSource === "comp" ? (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#eaf2ff] text-[#0058d8] border border-[#bfdbfe]">
                              Comp Pro
                            </span>
                          ) : u.plan === "Pro" ? (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#eaf2ff] text-[#0058d8]">
                              Pro
                            </span>
                          ) : (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#f3f6fa] text-[#475569]">
                              Free
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 tabular-nums">
                          <div className="text-[12.5px] font-medium text-[#0f172a]">
                            {u.todayUsage.messages} / {msgMax} msg
                          </div>
                          <div className="mt-1.5 h-1.5 w-24 rounded-full bg-[#e6ebf2] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                u.todayUsage.messages >= msgMax ? "bg-[#f59e0b]" : "bg-[#0066ff]"
                              }`}
                              style={{ width: `${msgPct}%` }}
                            />
                          </div>
                        </td>

                        <td className="py-3 px-3 tabular-nums">
                          <div
                            className={`text-[12.5px] font-medium ${
                              imgAtMax ? "text-[#d97706] font-semibold" : "text-[#0f172a]"
                            }`}
                          >
                            {u.todayUsage.images} / {imgMax} img
                          </div>
                          <div className="mt-1.5 h-1.5 w-20 rounded-full bg-[#e6ebf2] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                imgAtMax ? "bg-[#f59e0b]" : "bg-[#00c8ff]"
                              }`}
                              style={{ width: `${imgPct}%` }}
                            />
                          </div>
                        </td>

                        <td className="py-3 px-3 text-[12.5px] text-[#475569] tabular-nums">
                          {fmtBytes(u.storageBytes)}
                        </td>

                        <td className="py-3 pl-3 pr-4 text-right text-[12.5px] text-[#64748b] whitespace-nowrap">
                          {fmtRelative(u.lastSignInAt || u.createdAt)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right User Inspector Card */}
        <aside className="rounded-2xl border border-[#e6ebf2] bg-white p-5 space-y-5">
          {!selected ? (
            <p className="text-[13.5px] text-[#64748b] py-8 text-center">
              Select a user to inspect operational details.
            </p>
          ) : (
            <>
              {/* Profile Header */}
              <div className="flex items-start gap-3">
                <div
                  className={`size-11 rounded-full shrink-0 flex items-center justify-center text-[14px] font-semibold ${
                    selected.suspended
                      ? "bg-[#fef2f2] text-[#dc2626] border border-[#fecaca]"
                      : selected.plan === "Pro"
                      ? "bg-gradient-to-br from-[#00C6FF] to-[#0055FF] text-white"
                      : "bg-[#f3f6fa] text-[#475569] border border-[#e6ebf2]"
                  }`}
                >
                  {selected.initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15.5px] font-bold text-[#0f172a] truncate">
                      {selected.name}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        selected.suspended
                          ? "bg-[#fef2f2] text-[#dc2626]"
                          : selected.plan === "Pro"
                          ? "bg-[#eaf2ff] text-[#0058d8]"
                          : "bg-[#f3f6fa] text-[#475569]"
                      }`}
                    >
                      {selected.suspended
                        ? "Suspended"
                        : selected.planSource === "comp"
                        ? "Comp Pro"
                        : `Aisod ${selected.plan}`}
                    </span>
                  </div>
                  <div className="text-[12.5px] text-[#64748b] truncate mt-0.5">
                    {selected.email} · Joined {fmtJoinDate(selected.createdAt)}
                  </div>
                </div>
              </div>

              {/* Privacy Guard Banner */}
              <div className="rounded-xl bg-[#f6f8fb] border border-[#e6ebf2] px-3.5 py-2.5 flex items-start gap-2.5">
                <svg
                  className="shrink-0 text-[#64748b] mt-0.5"
                  width={15}
                  height={15}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.85}
                >
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                <p className="text-[12px] text-[#475569] leading-relaxed">
                  <strong className="font-semibold text-[#0f172a]">Privacy protected:</strong> Chat
                  messages and private images are never accessible to admins.
                </p>
              </div>

              {/* Today's Usage */}
              {selectedLimits && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[13px] font-semibold text-[#0f172a]">
                      Today&apos;s Usage (UTC)
                    </h4>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void exec(
                          "reset_quota",
                          selected.id,
                          { action: "reset_quota" },
                          `Reset today’s quota for ${selected.email}`
                        )
                      }
                      className="text-[12.5px] font-medium text-[#0066ff] hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      {busyAction === "reset_quota" ? "Resetting…" : "Reset quota"}
                    </button>
                  </div>

                  {(
                    [
                      ["messages", "Messages & rewrites", "bg-[#0066ff]"],
                      ["images", "Images, edits & upscales", "bg-[#00c8ff]"],
                      ["voice", "Voice replies", "bg-[#94a3b8]"],
                    ] as const
                  ).map(([key, label, barColor]) => {
                    const used = selected.todayUsage[key];
                    const max = selectedLimits[key];
                    const pct = Math.min(100, (used / Math.max(1, max)) * 100);
                    return (
                      <div key={key} className="space-y-1">
                        <div className="flex items-center justify-between text-[12.5px]">
                          <span className="text-[#475569]">{label}</span>
                          <span className="tabular-nums font-semibold text-[#0f172a]">
                            {used} / {max}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#e6ebf2] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${used >= max ? "bg-[#f59e0b]" : barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Account Metadata Box */}
              <div className="rounded-xl bg-[#f8fafc] border border-[#edf1f7] p-3.5 grid grid-cols-2 gap-3 text-[12px]">
                <div>
                  <div className="text-[#64748b]">Stripe Customer</div>
                  <div className="font-mono text-[#0f172a] font-medium truncate mt-0.5">
                    {selected.stripeCustomerId || "Not linked"}
                  </div>
                </div>
                <div>
                  <div className="text-[#64748b]">Subscription</div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      selected.plan === "Pro" ? "text-[#059669]" : "text-[#475569]"
                    }`}
                  >
                    {selected.planSource === "comp"
                      ? selected.compProUntil === "forever"
                        ? "Comp · Forever"
                        : `Comp · until ${fmtJoinDate(selected.compProUntil)}`
                      : selected.subscriptionStatus
                      ? selected.subscriptionStatus.replace("_", " ")
                      : "Free tier"}
                  </div>
                </div>
                <div>
                  <div className="text-[#64748b]">Saved Items</div>
                  <div className="font-semibold text-[#0f172a] mt-0.5 tabular-nums">
                    {fmtNumber(selected.threadCount)} chats · {fmtNumber(selected.documentCount)} docs
                  </div>
                </div>
                <div>
                  <div className="text-[#64748b]">Storage Bucket</div>
                  <div className="font-semibold text-[#0f172a] mt-0.5 tabular-nums">
                    {fmtBytes(selected.storageBytes)}
                  </div>
                </div>
              </div>

              {/* Admin Actions */}
              <div className="space-y-2.5">
                <h4 className="text-[13px] font-semibold text-[#0f172a]">Admin Actions</h4>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => {
                      setCompTargetId(selected.id);
                      onOpenCompModal(selected.id);
                    }}
                    className="h-9 px-3 rounded-xl bg-[#0066ff] hover:bg-[#0055dd] text-white text-[12.5px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {selected.planSource === "comp" ? "Manage Comp Pro" : "Comp Pro (30d)"}
                  </button>

                  {selected.stripeCustomerId ? (
                    <a
                      href={`https://dashboard.stripe.com/customers/${encodeURIComponent(selected.stripeCustomerId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3 rounded-xl border border-[#d5dde8] bg-white hover:bg-[#f6f8fb] text-[#0f172a] text-[12.5px] font-semibold flex items-center justify-center gap-1 transition-colors"
                    >
                      Stripe Portal
                      <span aria-hidden="true">↗</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction !== null || (isSelf && selected.isAdmin)}
                      onClick={() =>
                        void exec(
                          "set_admin",
                          selected.id,
                          { action: "set_admin", isAdmin: !selected.isAdmin },
                          selected.isAdmin
                            ? `Removed admin role from ${selected.email}`
                            : `Granted admin role to ${selected.email}`
                        )
                      }
                      className="h-9 px-3 rounded-xl border border-[#d5dde8] bg-white hover:bg-[#f6f8fb] text-[#0f172a] text-[12.5px] font-semibold transition-colors disabled:opacity-45 cursor-pointer"
                    >
                      {busyAction === "set_admin"
                        ? "Updating…"
                        : selected.isAdmin
                        ? "Revoke Admin"
                        : "Make Admin"}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busyAction !== null || isSelf}
                    title={isSelf ? "Use Settings to sign out of your own account" : undefined}
                    onClick={() =>
                      void exec(
                        "sign_out",
                        selected.id,
                        { action: "sign_out" },
                        `Signed out all sessions for ${selected.email}`
                      )
                    }
                    className="h-9 px-3 rounded-xl border border-[#d5dde8] bg-white hover:bg-[#f6f8fb] text-[#0f172a] text-[12.5px] font-semibold transition-colors disabled:opacity-45 cursor-pointer"
                  >
                    {busyAction === "sign_out" ? "Revoking…" : "Force sign-out"}
                  </button>

                  {confirmSuspend ? (
                    <button
                      type="button"
                      disabled={busyAction !== null || isSelf}
                      onClick={() =>
                        void exec(
                          "suspend",
                          selected.id,
                          { action: "suspend", suspended: !selected.suspended },
                          selected.suspended
                            ? `Unsuspended ${selected.email}`
                            : `Suspended ${selected.email}`
                        )
                      }
                      className="h-9 px-3 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[12.5px] font-semibold transition-colors disabled:opacity-45 cursor-pointer"
                    >
                      {busyAction === "suspend"
                        ? "Working…"
                        : selected.suspended
                        ? "Confirm Unsuspend"
                        : "Confirm Suspend"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction !== null || isSelf}
                      title={isSelf ? "You can’t suspend your own admin account" : undefined}
                      onClick={() => setConfirmSuspend(true)}
                      className={`h-9 px-3 rounded-xl border text-[12.5px] font-semibold transition-colors disabled:opacity-45 cursor-pointer ${
                        selected.suspended
                          ? "border-[#10b981]/40 bg-[#ecfdf5] text-[#059669] hover:bg-[#d1fae5]"
                          : "border-[#fecaca] bg-white text-[#dc2626] hover:bg-[#fef2f2]"
                      }`}
                    >
                      {selected.suspended ? "Unsuspend user" : "Suspend user"}
                    </button>
                  )}
                </div>
              </div>

              {/* Operational Summary */}
              <div className="pt-3 border-t border-[#edf1f7] space-y-2 text-[12px]">
                <div className="text-[12.5px] font-semibold text-[#0f172a]">Account Details</div>
                <div className="flex justify-between gap-2 text-[#475569]">
                  <span>Auth provider</span>
                  <span className="font-medium text-[#0f172a] capitalize">{selected.provider}</span>
                </div>
                <div className="flex justify-between gap-2 text-[#475569]">
                  <span>Last sign-in</span>
                  <span className="font-medium text-[#0f172a]">
                    {fmtRelative(selected.lastSignInAt)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[#475569]">
                  <span>User ID</span>
                  <span className="font-mono text-[11px] text-[#64748b] truncate max-w-[180px]">
                    {selected.id}
                  </span>
                </div>
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Comp Pro Modal */}
      {compModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/35 backdrop-blur-[1px]"
          onClick={onCloseCompModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="comp-pro-title"
            className="w-full max-w-md rounded-2xl border border-[#e6ebf2] bg-white p-5 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.2)] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 id="comp-pro-title" className="text-[16px] font-bold text-[#0f172a]">
                Grant Comp Pro Access
              </h3>
              <p className="text-[13px] text-[#64748b] mt-1">
                Grants Pro daily quotas immediately via Supabase <code className="font-mono text-[11.5px]">app_metadata</code> without creating a Stripe charge.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="comp-user-select" className="text-[12.5px] font-semibold text-[#0f172a]">
                Account
              </label>
              <select
                id="comp-user-select"
                value={effectiveCompUserId}
                onChange={(e) => setCompTargetId(e.target.value)}
                className="w-full h-9 px-3 rounded-xl border border-[#d5dde8] bg-white text-[13px] text-[#0f172a] focus:outline-none focus:border-[#0066ff]"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email} ({u.plan})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="text-[12.5px] font-semibold text-[#0f172a]">Duration</div>
              <div className="grid grid-cols-4 gap-2">
                {([7, 30, 90, "forever"] as const).map((opt) => (
                  <button
                    key={String(opt)}
                    type="button"
                    onClick={() => setCompDays(opt)}
                    className={`h-9 rounded-xl border text-[12.5px] font-semibold transition-colors cursor-pointer ${
                      compDays === opt
                        ? "border-[#0066ff] bg-[#eaf2ff] text-[#0058d8]"
                        : "border-[#e6ebf2] bg-[#f8fafc] text-[#475569] hover:bg-[#edf1f7]"
                    }`}
                  >
                    {opt === "forever" ? "Forever" : `${opt}d`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#edf1f7]">
              {effectiveCompUser?.planSource === "comp" ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={async () => {
                    if (!effectiveCompUser) return;
                    await exec(
                      "comp_revoke",
                      effectiveCompUser.id,
                      { action: "comp_pro", days: 0 },
                      `Revoked Comp Pro for ${effectiveCompUser.email}`
                    );
                    onCloseCompModal();
                  }}
                  className="h-9 px-3 rounded-xl border border-[#fecaca] text-[#dc2626] hover:bg-[#fef2f2] text-[12.5px] font-semibold cursor-pointer"
                >
                  Revoke Comp
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onCloseCompModal}
                  className="h-9 px-3.5 rounded-xl border border-[#d5dde8] bg-white hover:bg-[#f6f8fb] text-[#475569] text-[13px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!effectiveCompUser || busyAction !== null}
                  onClick={async () => {
                    if (!effectiveCompUser) return;
                    await exec(
                      "comp_grant",
                      effectiveCompUser.id,
                      { action: "comp_pro", days: compDays },
                      `Granted Comp Pro (${compDays === "forever" ? "forever" : `${compDays}d`}) to ${effectiveCompUser.email}`
                    );
                    onCloseCompModal();
                  }}
                  className="h-9 px-4 rounded-xl bg-[#0066ff] hover:bg-[#0055dd] text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {busyAction === "comp_grant" ? "Saving…" : "Grant Pro"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

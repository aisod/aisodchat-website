"use client";

import React, { useMemo, useState } from "react";
import {
  fmtCurrencyCents,
  fmtJoinDate,
  fmtNumber,
  fmtRelative,
  fmtShortTimestamp,
  type AdminAuditPayload,
  type AdminHealthPayload,
  type AdminOverviewData,
  type AdminShareRow,
  type AdminUsersPayload,
} from "./admin-types";

/* -------------------------------------------------------------------------- */
/*  Billing & Plans View                                                      */
/* -------------------------------------------------------------------------- */

export function AdminBillingView({
  overview,
  usersData,
  onInspectUser,
  onOpenCompModal,
}: {
  overview: AdminOverviewData | null;
  usersData: AdminUsersPayload | null;
  onInspectUser: (userId: string) => void;
  onOpenCompModal: (userId?: string) => void;
}) {
  const proUsers = useMemo(
    () => (usersData?.users ?? []).filter((u) => u.plan === "Pro"),
    [usersData]
  );

  const stripeActive = proUsers.filter((u) => u.planSource === "stripe").length;
  const compCount = proUsers.filter((u) => u.planSource === "comp").length;
  const kpis = overview?.kpis;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
          <div className="text-[13px] font-medium text-[#475569]">Monthly Recurring Revenue</div>
          <div className="mt-2 text-[28px] font-bold text-[#0f172a] tabular-nums">
            {fmtCurrencyCents(kpis?.mrrCents ?? 0)}
          </div>
          <div className="mt-1.5 text-[12.5px] text-[#64748b]">
            {usersData?.billingEnabled ? "Stripe live sync active" : "Stripe checkout unconfigured"}
          </div>
        </div>

        <div className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
          <div className="text-[13px] font-medium text-[#475569]">Paid Stripe Pro</div>
          <div className="mt-2 text-[28px] font-bold text-[#0f172a] tabular-nums">
            {fmtNumber(stripeActive)}
          </div>
          <div className="mt-1.5 text-[12.5px] text-[#64748b]">
            {kpis?.conversionPct ?? 0}% overall conversion
          </div>
        </div>

        <div className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
          <div className="text-[13px] font-medium text-[#475569]">Comped Pro Accounts</div>
          <div className="mt-2 text-[28px] font-bold text-[#0058d8] tabular-nums">
            {fmtNumber(compCount)}
          </div>
          <div className="mt-1.5 text-[12.5px] text-[#64748b]">Granted via Admin Console</div>
        </div>

        <div className="rounded-2xl border border-[#e6ebf2] bg-white p-5">
          <div className="text-[13px] font-medium text-[#475569]">Past Due Renewals</div>
          <div
            className={`mt-2 text-[28px] font-bold tabular-nums ${
              (kpis?.pastDueCount ?? 0) > 0 ? "text-[#dc2626]" : "text-[#0f172a]"
            }`}
          >
            {fmtNumber(kpis?.pastDueCount ?? 0)}
          </div>
          <div className="mt-1.5 text-[12.5px] text-[#64748b]">Auto-downgraded until paid</div>
        </div>
      </div>

      <section className="rounded-2xl border border-[#e6ebf2] bg-white overflow-hidden">
        <div className="p-4 border-b border-[#e6ebf2] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15.5px] font-semibold text-[#0f172a]">Pro Subscribers &amp; Comps</h2>
            <p className="text-[12.5px] text-[#64748b] mt-0.5">
              Every account currently receiving Aisod Pro daily limits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenCompModal()}
            className="h-9 px-3.5 rounded-xl bg-[#0066ff] hover:bg-[#0055dd] text-white text-[13px] font-semibold cursor-pointer"
          >
            + Grant Comp Pro
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-[#e6ebf2] text-[11px] font-semibold uppercase tracking-wider text-[#64748b] bg-[#fafbfd]">
                <th className="py-2.5 pl-4 pr-3">Account</th>
                <th className="py-2.5 px-3">Source</th>
                <th className="py-2.5 px-3">Stripe ID / Expiry</th>
                <th className="py-2.5 px-3">Usage Today</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1f7]">
              {proUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[13.5px] text-[#64748b]">
                    No Pro accounts yet. Grant Comp Pro or configure Stripe keys to start billing.
                  </td>
                </tr>
              ) : (
                proUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-[#f8fafc]">
                    <td className="py-3 pl-4 pr-3">
                      <div className="text-[13.5px] font-semibold text-[#0f172a]">{u.name}</div>
                      <div className="text-[12px] text-[#64748b]">{u.email}</div>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold ${
                          u.planSource === "comp"
                            ? "bg-[#eaf2ff] text-[#0058d8]"
                            : "bg-[#ecfdf5] text-[#059669]"
                        }`}
                      >
                        {u.planSource === "comp" ? "Comped Pro" : "Stripe Pro"}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[12.5px] text-[#475569] font-mono">
                      {u.planSource === "comp"
                        ? u.compProUntil === "forever"
                          ? "Forever"
                          : `Until ${fmtJoinDate(u.compProUntil)}`
                        : u.stripeCustomerId || "—"}
                    </td>
                    <td className="py-3 px-3 text-[12.5px] text-[#475569] tabular-nums">
                      {u.todayUsage.messages} msg · {u.todayUsage.images} img · {u.todayUsage.voice} voice
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right">
                      <button
                        type="button"
                        onClick={() => onInspectUser(u.id)}
                        className="h-8 px-3 rounded-lg border border-[#d5dde8] bg-white hover:bg-[#f6f8fb] text-[12.5px] font-medium text-[#0f172a] cursor-pointer"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Health & Errors View                                                      */
/* -------------------------------------------------------------------------- */

export function AdminHealthView({
  data,
  loading,
}: {
  data: AdminHealthPayload | null;
  loading: boolean;
}) {
  if (!data && loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-[#f3f6fa] border border-[#e6ebf2]" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-[#f3f6fa] border border-[#e6ebf2]" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-[#e6ebf2] bg-white p-8 text-center text-[13.5px] text-[#64748b]">
        Couldn&apos;t load health diagnostics.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Health Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {data.health.map((item) => {
          const badge =
            item.status === "operational"
              ? "bg-[#ecfdf5] text-[#059669]"
              : item.status === "degraded"
              ? "bg-[#fffbeb] text-[#b45309]"
              : "bg-[#f3f6fa] text-[#64748b]";
          return (
            <div key={item.id} className="rounded-2xl border border-[#e6ebf2] bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-semibold text-[#0f172a]">{item.name}</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${badge}`}>
                  {item.status}
                </span>
              </div>
              <div className="mt-2.5 text-[12.5px] text-[#475569]">{item.detail}</div>
            </div>
          );
        })}
      </div>

      {/* Pending Migrations */}
      {data.pendingMigrations.length > 0 && (
        <section className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] p-4">
          <div className="text-[13.5px] font-semibold text-[#92400e]">
            Database Migrations Pending
          </div>
          <p className="text-[12.5px] text-[#a16207] mt-1">
            Apply these migrations to your Supabase project when ready to persist usage counters, live config switches, error history, and audit logs across deploys:
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {data.pendingMigrations.map((m) => (
              <code
                key={m}
                className="px-2.5 py-1 rounded-lg bg-white border border-[#fde68a] text-[12px] font-mono text-[#92400e]"
              >
                supabase/migrations/{m}
              </code>
            ))}
          </div>
        </section>
      )}

      {/* Grouped Errors + Chronological Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section className="rounded-2xl border border-[#e6ebf2] bg-white overflow-hidden">
          <div className="p-4 border-b border-[#e6ebf2] flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0f172a]">Grouped Errors</h2>
              <p className="text-[12px] text-[#64748b] mt-0.5">
                {data.errorsPersisted ? "Stored in system_errors" : "Live worker ring buffer"}
              </p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#f3f6fa] text-[#475569]">
              {data.groupedErrors.length} groups
            </span>
          </div>
          {data.groupedErrors.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[#64748b]">
              No system errors recorded.
            </div>
          ) : (
            <div className="divide-y divide-[#edf1f7]">
              {data.groupedErrors.map((g) => (
                <div
                  key={`${g.area}-${g.operation}-${g.kind}-${g.status ?? ""}`}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[12.5px] font-semibold text-[#0f172a] truncate">
                      {g.area}.{g.operation}
                      {g.status ? ` · HTTP ${g.status}` : ""}
                    </div>
                    <div className="text-[12px] text-[#64748b] truncate">
                      {g.kind} · Last seen {fmtRelative(g.latest)}
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[#fef2f2] text-[#dc2626] tabular-nums shrink-0">
                    {g.count}×
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#e6ebf2] bg-white overflow-hidden">
          <div className="p-4 border-b border-[#e6ebf2] flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#0f172a]">Recent Events</h2>
            <span className="text-[12px] text-[#64748b] tabular-nums">
              {data.recentErrors.length} shown
            </span>
          </div>
          {data.recentErrors.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[#64748b]">
              All clean — no recent failure events.
            </div>
          ) : (
            <div className="divide-y divide-[#edf1f7] max-h-[420px] overflow-y-auto">
              {data.recentErrors.map((e) => (
                <div key={e.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-[12.5px]">
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-[#0f172a]">
                      {e.area}.{e.operation}
                    </span>
                    <span className="text-[#64748b]"> · {e.kind}</span>
                    {e.status ? (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#fef2f2] text-[#dc2626] font-mono text-[11px]">
                        {e.status}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[11.5px] text-[#94a3b8] shrink-0">
                    {fmtRelative(e.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Shared Links View                                                         */
/* -------------------------------------------------------------------------- */

export function AdminSharesView({
  shares,
  loading,
  onRevoke,
}: {
  shares: AdminShareRow[] | null;
  loading: boolean;
  onRevoke: (id: string) => Promise<void>;
}) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (shares ?? []).filter(
      (s) =>
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.ownerEmail.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
    );
  }, [shares, query]);

  return (
    <section className="rounded-2xl border border-[#e6ebf2] bg-white overflow-hidden">
      <div className="p-4 border-b border-[#e6ebf2] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15.5px] font-semibold text-[#0f172a]">Public Shared Links</h2>
          <p className="text-[12.5px] text-[#64748b] mt-0.5">
            Only snapshots users explicitly published via Share Chat appear here. Private chats remain hidden.
          </p>
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter title or owner..."
          aria-label="Filter shared links"
          className="h-8 w-56 px-3 rounded-xl bg-[#f6f8fb] border border-[#e6ebf2] text-[13px] text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:border-[#0066ff] focus:bg-white"
        />
      </div>

      {!shares && loading ? (
        <div className="p-10 text-center text-[13.5px] text-[#64748b]">Loading shared snapshots…</div>
      ) : list.length === 0 ? (
        <div className="p-10 text-center text-[13.5px] text-[#64748b]">
          No active public share links found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-[#e6ebf2] text-[11px] font-semibold uppercase tracking-wider text-[#64748b] bg-[#fafbfd]">
                <th className="py-2.5 pl-4 pr-3">Snapshot Title</th>
                <th className="py-2.5 px-3">Owner</th>
                <th className="py-2.5 px-3">Content</th>
                <th className="py-2.5 px-3">Created</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1f7]">
              {list.map((s) => (
                <tr key={s.id} className="hover:bg-[#f8fafc]">
                  <td className="py-3 pl-4 pr-3">
                    <div className="text-[13.5px] font-semibold text-[#0f172a] truncate max-w-[280px]">
                      {s.title}
                    </div>
                    <div className="font-mono text-[11.5px] text-[#94a3b8] truncate max-w-[280px]">
                      {s.url}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-[12.5px] text-[#475569]">{s.ownerEmail}</td>
                  <td className="py-3 px-3 text-[12.5px] text-[#475569]">
                    {s.messageCount} messages
                    {s.hasImages && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-[#eaf2ff] text-[#0058d8] text-[11px] font-semibold">
                        Images
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-[12.5px] text-[#64748b]">
                    {fmtRelative(s.createdAt)}
                  </td>
                  <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-2.5 rounded-lg border border-[#d5dde8] bg-white hover:bg-[#f6f8fb] text-[12px] font-medium text-[#0f172a] inline-flex items-center"
                      >
                        Open ↗
                      </a>
                      {confirmId === s.id ? (
                        <button
                          type="button"
                          disabled={busyId === s.id}
                          onClick={async () => {
                            setBusyId(s.id);
                            try {
                              await onRevoke(s.id);
                              setConfirmId(null);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="h-8 px-2.5 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[12px] font-semibold cursor-pointer"
                        >
                          {busyId === s.id ? "Revoking…" : "Confirm"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmId(s.id)}
                          className="h-8 px-2.5 rounded-lg border border-[#fecaca] text-[#dc2626] hover:bg-[#fef2f2] text-[12px] font-semibold cursor-pointer"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Audit Log View                                                            */
/* -------------------------------------------------------------------------- */

export function AdminAuditView({
  data,
  loading,
}: {
  data: AdminAuditPayload | null;
  loading: boolean;
}) {
  const [query, setQuery] = useState("");
  const entries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.entries ?? []).filter(
      (e) =>
        !q ||
        e.actorEmail.toLowerCase().includes(q) ||
        e.action.toLowerCase().includes(q) ||
        e.target.toLowerCase().includes(q)
    );
  }, [data, query]);

  return (
    <section className="rounded-2xl border border-[#e6ebf2] bg-white overflow-hidden">
      <div className="p-4 border-b border-[#e6ebf2] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15.5px] font-semibold text-[#0f172a]">Admin Audit Log</h2>
          <p className="text-[12.5px] text-[#64748b] mt-0.5">
            {data?.persisted
              ? "Immutable record stored in admin_audit_log."
              : "Active session record (apply admin_console migration to persist permanently)."}
          </p>
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter actor, action, target..."
          aria-label="Filter audit log"
          className="h-8 w-60 px-3 rounded-xl bg-[#f6f8fb] border border-[#e6ebf2] text-[13px] text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:border-[#0066ff] focus:bg-white"
        />
      </div>

      {!data && loading ? (
        <div className="p-10 text-center text-[13.5px] text-[#64748b]">Loading audit trail…</div>
      ) : entries.length === 0 ? (
        <div className="p-10 text-center text-[13.5px] text-[#64748b]">
          No admin actions recorded yet. Every config change, Comp Pro grant, suspension, quota reset, and link revocation is logged here.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-[#e6ebf2] text-[11px] font-semibold uppercase tracking-wider text-[#64748b] bg-[#fafbfd]">
                <th className="py-2.5 pl-4 pr-3">When</th>
                <th className="py-2.5 px-3">Admin</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Target</th>
                <th className="py-2.5 pl-3 pr-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1f7]">
              {entries.map((entry) => (
                <tr key={entry.id} className="hover:bg-[#f8fafc]">
                  <td className="py-3 pl-4 pr-3 text-[12.5px] text-[#64748b] whitespace-nowrap">
                    {fmtShortTimestamp(entry.createdAt)}
                  </td>
                  <td className="py-3 px-3 text-[12.5px] font-medium text-[#0f172a]">
                    {entry.actorEmail}
                  </td>
                  <td className="py-3 px-3">
                    <span className="inline-flex px-2 py-0.5 rounded-md font-mono text-[11.5px] font-semibold bg-[#eaf2ff] text-[#0058d8]">
                      {entry.action}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[12.5px] text-[#475569] font-mono">
                    {entry.target || "—"}
                  </td>
                  <td className="py-3 pl-3 pr-4 text-[12px] text-[#64748b] font-mono max-w-[280px] truncate">
                    {Object.keys(entry.details ?? {}).length > 0
                      ? JSON.stringify(entry.details)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AisodLogo } from "@/components/AisodLogo";
import { AuthScreen } from "@/components/AuthScreen";
import { DAILY_LIMITS } from "@/lib/plans";
import { authJsonHeaders, supabase } from "@/lib/supabase-client";
import { AdminControlsView, type ControlsDraft } from "./AdminControlsView";
import {
  AdminAuditView,
  AdminBillingView,
  AdminHealthView,
  AdminSharesView,
} from "./AdminOtherViews";
import { AdminOverviewView } from "./AdminOverviewView";
import { AdminUsersView } from "./AdminUsersView";
import {
  fmtNumber,
  initialsFor,
  type AdminAuditPayload,
  type AdminHealthPayload,
  type AdminMe,
  type AdminOverviewData,
  type AdminShareRow,
  type AdminTab,
  type AdminUsersPayload,
  type AppConfig,
  type ToastItem,
} from "./admin-types";

const DEFAULT_DRAFT: ControlsDraft = {
  signupsEnabled: true,
  imagesEnabled: true,
  abliteratedEnabled: true,
  bannerEnabled: false,
  maintenanceBanner: "",
  limits: {
    Free: { ...DAILY_LIMITS.Free },
    Pro: { ...DAILY_LIMITS.Pro },
  },
};

function configToDraft(c: AppConfig): ControlsDraft {
  return {
    signupsEnabled: c.signupsEnabled,
    imagesEnabled: c.imagesEnabled,
    abliteratedEnabled: c.abliteratedEnabled,
    bannerEnabled: Boolean(c.maintenanceBanner.trim()),
    maintenanceBanner: c.maintenanceBanner,
    limits: {
      Free: { ...c.limits.Free },
      Pro: { ...c.limits.Pro },
    },
  };
}

const TAB_TITLES: Record<AdminTab, string> = {
  overview: "Overview",
  users: "Users & Quotas",
  billing: "Billing & Plans",
  controls: "Models, Limits & Controls",
  health: "Health & Errors",
  shares: "Shared Links",
  audit: "Audit Log",
};

export function AdminConsole() {
  const [authState, setAuthState] = useState<"loading" | "unauth" | "forbidden" | "ready">("loading");
  const [me, setMe] = useState<AdminMe | null>(null);
  const [tab, setTab] = useState<AdminTab>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Cached tab payloads for instant <1ms tab switching
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [usersData, setUsersData] = useState<AdminUsersPayload | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [draft, setDraft] = useState<ControlsDraft>(DEFAULT_DRAFT);
  const [healthData, setHealthData] = useState<AdminHealthPayload | null>(null);
  const [shares, setShares] = useState<AdminShareRow[] | null>(null);
  const [auditData, setAuditData] = useState<AdminAuditPayload | null>(null);

  const [loadingTab, setLoadingTab] = useState<Partial<Record<AdminTab, boolean>>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  // Interactive UI states
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [compModalOpen, setCompModalOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);

  const pushToast = useCallback((kind: ToastItem["kind"], message: string) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-2), { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const authedFetch = useCallback(async (url: string, init?: RequestInit) => {
    const headers = await authJsonHeaders();
    return fetch(url, {
      ...init,
      cache: "no-store",
      headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
    });
  }, []);

  const fetchOverview = useCallback(
    async (refresh = false) => {
      const res = await authedFetch(`/api/admin/overview${refresh ? "?refresh=1" : ""}`);
      if (!res.ok) return;
      const data = (await res.json()) as AdminOverviewData;
      setOverview(data);
      setConfig((prev) => {
        if (!prev || refresh) {
          setDraft(configToDraft(data.config));
          return data.config;
        }
        return prev;
      });
    },
    [authedFetch]
  );

  const fetchUsers = useCallback(
    async (refresh = false) => {
      const res = await authedFetch(`/api/admin/users${refresh ? "?refresh=1" : ""}`);
      if (!res.ok) return;
      const data = (await res.json()) as AdminUsersPayload;
      setUsersData(data);
      setSelectedUserId((prev) => prev ?? data.users[0]?.id ?? null);
    },
    [authedFetch]
  );

  const fetchHealth = useCallback(
    async (refresh = false) => {
      const res = await authedFetch(`/api/admin/health${refresh ? "?refresh=1" : ""}`);
      if (!res.ok) return;
      setHealthData((await res.json()) as AdminHealthPayload);
    },
    [authedFetch]
  );

  const fetchShares = useCallback(async () => {
    const res = await authedFetch("/api/admin/shares");
    if (!res.ok) return;
    const data = (await res.json()) as { shares: AdminShareRow[] };
    setShares(data.shares);
  }, [authedFetch]);

  const fetchAudit = useCallback(async () => {
    const res = await authedFetch("/api/admin/audit");
    if (!res.ok) return;
    setAuditData((await res.json()) as AdminAuditPayload);
  }, [authedFetch]);

  const navigateTab = useCallback(
    (next: AdminTab) => {
      setTab(next);
      setMobileNavOpen(false);
      if (authState !== "ready") return;
      if (next === "shares" && shares === null) {
        setLoadingTab((p) => ({ ...p, shares: true }));
        void fetchShares().finally(() => setLoadingTab((p) => ({ ...p, shares: false })));
      } else if (next === "audit" && auditData === null) {
        setLoadingTab((p) => ({ ...p, audit: true }));
        void fetchAudit().finally(() => setLoadingTab((p) => ({ ...p, audit: false })));
      } else if (next === "health" && healthData === null) {
        setLoadingTab((p) => ({ ...p, health: true }));
        void fetchHealth(false).finally(() => setLoadingTab((p) => ({ ...p, health: false })));
      } else if (next === "billing" && usersData === null) {
        setLoadingTab((p) => ({ ...p, users: true }));
        void fetchUsers(false).finally(() => setLoadingTab((p) => ({ ...p, users: false })));
      }
    },
    [authState, shares, auditData, healthData, usersData, fetchShares, fetchAudit, fetchHealth, fetchUsers]
  );

  // Verify admin identity on mount and whenever Supabase session changes
  useEffect(() => {
    let active = true;
    const verify = async () => {
      try {
        const { data } = await supabase().auth.getSession();
        if (!active) return;
        if (!data.session) {
          setMe(null);
          setAuthState("unauth");
          return;
        }
        const res = await authedFetch("/api/admin/me");
        if (!active) return;
        if (res.status === 401) {
          setMe(null);
          setAuthState("unauth");
          return;
        }
        const info = (await res.json()) as AdminMe;
        if (!active) return;
        setMe(info);
        setAuthState(info.isAdmin ? "ready" : "forbidden");
      } catch {
        if (active) setAuthState("unauth");
      }
    };
    void verify();
    const { data: sub } = supabase().auth.onAuthStateChange(() => {
      void verify();
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [authedFetch]);

  // Prefetch overview + users + health in parallel as soon as admin is ready
  useEffect(() => {
    if (authState !== "ready") return;
    let active = true;
    const loadInitial = async () => {
      const [ovRes, usRes, heRes] = await Promise.all([
        authedFetch("/api/admin/overview"),
        authedFetch("/api/admin/users"),
        authedFetch("/api/admin/health"),
      ]);
      if (!active) return;
      if (ovRes.ok) {
        const ov = (await ovRes.json()) as AdminOverviewData;
        if (active) {
          setOverview(ov);
          setConfig(ov.config);
          setDraft(configToDraft(ov.config));
        }
      }
      if (usRes.ok) {
        const us = (await usRes.json()) as AdminUsersPayload;
        if (active) {
          setUsersData(us);
          setSelectedUserId((prev) => prev ?? us.users[0]?.id ?? null);
        }
      }
      if (heRes.ok) {
        const he = (await heRes.json()) as AdminHealthPayload;
        if (active) setHealthData(he);
      }
      if (active) setLoadingTab({});
    };
    void loadInitial();
    return () => {
      active = false;
    };
  }, [authState, authedFetch]);

  // Global Cmd+K / Ctrl+K shortcut + Escape
  useEffect(() => {
    if (authState !== "ready") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((o) => !o);
        setCmdQuery("");
      } else if (e.key === "Escape") {
        setCmdOpen(false);
        setCompModalOpen(false);
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [authState]);

  const configDirty = useMemo(() => {
    if (!config) return false;
    const effectiveBanner = draft.bannerEnabled ? draft.maintenanceBanner.trim() : "";
    return (
      draft.signupsEnabled !== config.signupsEnabled ||
      draft.imagesEnabled !== config.imagesEnabled ||
      draft.abliteratedEnabled !== config.abliteratedEnabled ||
      effectiveBanner !== config.maintenanceBanner.trim() ||
      JSON.stringify(draft.limits) !== JSON.stringify(config.limits)
    );
  }, [config, draft]);

  async function saveConfigPatch(patch: Record<string, unknown>, message: string) {
    setSavingConfig(true);
    try {
      const res = await authedFetch("/api/admin/config", {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error || "Couldn’t save configuration.");
        return;
      }
      const next = data as AppConfig;
      setConfig(next);
      setDraft(configToDraft(next));
      setOverview((prev) => (prev ? { ...prev, config: next } : prev));
      setUsersData((prev) => (prev ? { ...prev, limits: next.limits } : prev));
      pushToast("success", message);
      if (auditData) void fetchAudit();
    } catch {
      pushToast("error", "Network error saving configuration.");
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleSaveControls() {
    await saveConfigPatch(
      {
        signupsEnabled: draft.signupsEnabled,
        imagesEnabled: draft.imagesEnabled,
        abliteratedEnabled: draft.abliteratedEnabled,
        maintenanceBanner: draft.bannerEnabled ? draft.maintenanceBanner.trim() : "",
        limits: draft.limits,
      },
      "Saved models, limits, and controls."
    );
  }

  async function handleInstantSwitch(
    field: "signupsEnabled" | "imagesEnabled" | "abliteratedEnabled",
    nextVal: boolean
  ) {
    setDraft((d) => ({ ...d, [field]: nextVal }));
    const labels: Record<typeof field, string> = {
      signupsEnabled: nextVal ? "New signups resumed." : "New signups paused.",
      imagesEnabled: nextVal ? "Image generation enabled." : "Image generation paused.",
      abliteratedEnabled: nextVal ? "3A Abliterated enabled." : "3A Abliterated paused.",
    };
    await saveConfigPatch({ [field]: nextVal }, labels[field]);
  }

  async function handleUserAction(
    userId: string,
    payload: Record<string, unknown>,
    successMsg: string
  ): Promise<boolean> {
    try {
      const res = await authedFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error || "Action failed.");
        return false;
      }
      pushToast("success", successMsg);
      await Promise.all([fetchUsers(true), fetchOverview(true)]);
      if (auditData) void fetchAudit();
      return true;
    } catch {
      pushToast("error", "Couldn’t reach admin API.");
      return false;
    }
  }

  async function handleRevokeShare(id: string) {
    try {
      const res = await authedFetch("/api/admin/shares", {
        method: "DELETE",
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error || "Couldn’t revoke share link.");
        return;
      }
      setShares((prev) => (prev ? prev.filter((s) => s.id !== id) : prev));
      pushToast("success", "Revoked public share link.");
      if (auditData) void fetchAudit();
    } catch {
      pushToast("error", "Couldn’t revoke share link.");
    }
  }

  async function handleRefreshActive() {
    setRefreshing(true);
    try {
      if (tab === "overview") await fetchOverview(true);
      else if (tab === "users" || tab === "billing") await Promise.all([fetchUsers(true), fetchOverview(true)]);
      else if (tab === "controls") await Promise.all([fetchOverview(true), fetchHealth(true)]);
      else if (tab === "health") await fetchHealth(true);
      else if (tab === "shares") await fetchShares();
      else if (tab === "audit") await fetchAudit();
      pushToast("info", "Refreshed live data.");
    } finally {
      setRefreshing(false);
    }
  }

  function handleExportCsv() {
    const rows = usersData?.users ?? [];
    if (rows.length === 0) {
      pushToast("info", "No user rows to export.");
      return;
    }
    const header = [
      "id",
      "email",
      "name",
      "plan",
      "plan_source",
      "suspended",
      "messages_today",
      "images_today",
      "voice_today",
      "threads",
      "documents",
      "storage_bytes",
      "created_at",
      "last_sign_in_at",
    ];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      header.join(","),
      ...rows.map((u) =>
        [
          u.id,
          u.email,
          u.name,
          u.plan,
          u.planSource,
          u.suspended,
          u.todayUsage.messages,
          u.todayUsage.images,
          u.todayUsage.voice,
          u.threadCount,
          u.documentCount,
          u.storageBytes,
          u.createdAt,
          u.lastSignInAt ?? "",
        ]
          .map(esc)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aisodchat-users-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast("success", `Exported ${rows.length} users to CSV.`);
  }

  /* ------------------------------------------------------------------------ */
  /*  Auth Gates                                                              */
  /* ------------------------------------------------------------------------ */

  if (authState === "loading") {
    return (
      <div className="min-h-dvh bg-[#ffffff] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <AisodLogo size={36} />
          <div className="text-[13.5px] font-medium text-[#64748b]">Loading Admin Console…</div>
        </div>
      </div>
    );
  }

  if (authState === "unauth") {
    return <AuthScreen />;
  }

  if (authState === "forbidden") {
    return (
      <div className="min-h-dvh bg-[#f6f8fb] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#e6ebf2] bg-white p-7 shadow-[0_12px_36px_-12px_rgba(15,23,42,0.12)] text-center space-y-4">
          <div className="mx-auto size-12 rounded-2xl bg-[#eaf2ff] flex items-center justify-center">
            <AisodLogo size={28} />
          </div>
          <div>
            <h1 className="text-[19px] font-bold text-[#0f172a]">Admin access required</h1>
            <p className="text-[13.5px] text-[#475569] mt-1.5 leading-relaxed">
              Signed in as <strong className="text-[#0f172a]">{me?.email || "your account"}</strong>, which isn&apos;t listed as an AisodChat administrator.
            </p>
          </div>
          <div className="rounded-xl bg-[#f6f8fb] border border-[#e6ebf2] px-3.5 py-2.5 text-left text-[12px] text-[#475569] leading-relaxed">
            Add your email to <code className="font-mono text-[#0f172a]">ADMIN_EMAILS</code> on the server or set{" "}
            <code className="font-mono text-[#0f172a]">app_metadata.role = &quot;admin&quot;</code> in Supabase Auth.
          </div>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <Link
              href="/"
              className="h-9 px-4 rounded-xl bg-[#0066ff] hover:bg-[#0055dd] text-white text-[13px] font-semibold inline-flex items-center"
            >
              Back to AisodChat
            </Link>
            <button
              type="button"
              onClick={async () => {
                await supabase().auth.signOut({ scope: "local" });
                setAuthState("unauth");
              }}
              className="h-9 px-4 rounded-xl border border-[#d5dde8] bg-white hover:bg-[#f6f8fb] text-[#475569] text-[13px] font-medium cursor-pointer"
            >
              Switch account
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /*  Main Light-Theme Admin Console                                          */
  /* ------------------------------------------------------------------------ */

  const errorBadgeCount = healthData?.groupedErrors.length ?? 0;
  const allOperational =
    (overview?.health ?? []).length > 0 &&
    (overview?.health ?? []).every((h) => h.status !== "degraded");

  const opsNav: Array<{ id: AdminTab; label: string; badge?: string; icon: React.ReactNode }> = [
    {
      id: "overview",
      label: "Overview",
      icon: (
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      ),
    },
    {
      id: "users",
      label: "Users & Quotas",
      badge: usersData ? fmtNumber(usersData.counts.all) : overview ? fmtNumber(overview.kpis.totalUsers) : undefined,
      icon: (
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      ),
    },
    {
      id: "billing",
      label: "Billing & Plans",
      badge: overview ? `${overview.kpis.proUsers} Pro` : undefined,
      icon: (
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85}>
          <rect x="2" y="5" width="20" height="14" rx="2.5" />
          <path d="M2 10h20" />
        </svg>
      ),
    },
  ];

  const platformNav: Array<{
    id: AdminTab;
    label: string;
    badge?: string;
    badgeAlert?: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: "controls",
      label: "Models & Limits",
      icon: (
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85}>
          <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
        </svg>
      ),
    },
    {
      id: "health",
      label: "Health & Errors",
      badge: errorBadgeCount > 0 ? String(errorBadgeCount) : undefined,
      badgeAlert: errorBadgeCount > 0,
      icon: (
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85}>
          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
        </svg>
      ),
    },
    {
      id: "shares",
      label: "Shared Links",
      badge: shares !== null ? String(shares.length) : undefined,
      icon: (
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85}>
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
      ),
    },
    {
      id: "audit",
      label: "Audit Log",
      icon: (
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      ),
    },
  ];

  const cmdMatchesUsers = cmdQuery.trim()
    ? (usersData?.users ?? [])
        .filter(
          (u) =>
            u.email.toLowerCase().includes(cmdQuery.toLowerCase()) ||
            u.name.toLowerCase().includes(cmdQuery.toLowerCase())
        )
        .slice(0, 6)
    : [];

  const sidebarContent = (
    <aside className="flex flex-col w-[252px] shrink-0 h-full bg-[#f6f8fb] border-r border-[#e6ebf2] select-none">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-[#e6ebf2]/70 shrink-0">
        <button
          type="button"
          onClick={() => navigateTab("overview")}
          className="flex items-center gap-2.5 cursor-pointer"
        >
          <AisodLogo size={26} />
          <span className="text-[15.5px] font-bold tracking-tight text-[#0f172a]">AisodChat</span>
        </button>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#eaf2ff] text-[#0058d8] border border-[#bfdbfe]">
          Admin
        </span>
      </div>

      {/* Navigation Groups */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        <div>
          <div className="px-2.5 mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-[#94a3b8]">
            Operations
          </div>
          <nav className="space-y-1">
            {opsNav.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTab(item.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-[13.5px] transition-colors cursor-pointer ${
                    active
                      ? "bg-[#eaf2ff] text-[#0058d8] font-semibold"
                      : "text-[#475569] hover:bg-[#edf1f7] hover:text-[#0f172a] font-medium"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className={active ? "text-[#0066ff]" : "text-[#64748b]"}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && (
                    <span className="text-[11.5px] text-[#64748b] tabular-nums shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div>
          <div className="px-2.5 mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-[#94a3b8]">
            Platform
          </div>
          <nav className="space-y-1">
            {platformNav.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTab(item.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-[13.5px] transition-colors cursor-pointer ${
                    active
                      ? "bg-[#eaf2ff] text-[#0058d8] font-semibold"
                      : "text-[#475569] hover:bg-[#edf1f7] hover:text-[#0f172a] font-medium"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className={active ? "text-[#0066ff]" : "text-[#64748b]"}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && (
                    <span
                      className={`tabular-nums shrink-0 ${
                        item.badgeAlert
                          ? "px-1.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#fee2e2] text-[#dc2626]"
                          : "text-[11.5px] text-[#64748b]"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Sidebar Footer */}
      <div className="p-3 border-t border-[#e6ebf2] space-y-2.5 shrink-0">
        <Link
          href="/"
          className="w-full h-9 px-3 rounded-xl border border-[#e6ebf2] bg-white hover:bg-[#edf1f7] text-[13px] font-medium text-[#475569] hover:text-[#0f172a] flex items-center gap-2 transition-colors"
        >
          <span aria-hidden="true">←</span>
          <span>Back to AisodChat</span>
        </Link>

        <div className="flex items-center gap-2.5 px-1.5 py-1">
          <div className="size-8 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0055FF] text-white text-[12px] font-semibold flex items-center justify-center shrink-0">
            {initialsFor(me?.name ?? "", me?.email ?? "")}
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[#0f172a] truncate">
              {me?.name || "Admin"}
            </div>
            <div className="text-[11.5px] text-[#64748b] truncate">{me?.email}</div>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <div className="h-dvh w-full flex overflow-hidden bg-[#ffffff] text-[#0f172a]">
      {/* Desktop Sidebar */}
      <div className="hidden lg:flex h-full shrink-0">{sidebarContent}</div>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="absolute inset-0 bg-slate-950/35 backdrop-blur-[1px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col h-full bg-[#fafbfd]">
        {/* Top Bar */}
        <header className="h-16 px-4 lg:px-7 bg-white border-b border-[#e6ebf2] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden size-9 rounded-xl border border-[#e6ebf2] bg-[#f6f8fb] text-[#475569] flex items-center justify-center cursor-pointer shrink-0"
            >
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <h1 className="text-[18px] font-bold tracking-tight text-[#0f172a] truncate">
              {TAB_TITLES[tab]}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {tab === "overview" && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setCmdOpen(true);
                    setCmdQuery("");
                  }}
                  className="hidden md:flex items-center gap-2.5 h-9 px-3 rounded-xl bg-[#f6f8fb] border border-[#e6ebf2] hover:border-[#d5dde8] text-[13px] text-[#64748b] cursor-pointer"
                >
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <span>Search users, tabs...</span>
                  <kbd className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-white border border-[#e6ebf2] text-[#94a3b8]">
                    ⌘K
                  </kbd>
                </button>
                <button
                  type="button"
                  onClick={() => navigateTab("health")}
                  className={`hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[12.5px] font-semibold cursor-pointer ${
                    allOperational
                      ? "bg-[#ecfdf5] text-[#059669] border border-[#a7f3d0]"
                      : "bg-[#fffbeb] text-[#b45309] border border-[#fde68a]"
                  }`}
                >
                  <span
                    className={`size-2 rounded-full ${
                      allOperational ? "bg-[#10b981]" : "bg-[#f59e0b]"
                    }`}
                  />
                  {allOperational ? "All systems operational" : "Check service health"}
                </button>
              </>
            )}

            {tab === "users" && (
              <>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="h-9 px-3 rounded-xl border border-[#d5dde8] bg-white hover:bg-[#f6f8fb] text-[13px] font-semibold text-[#0f172a] cursor-pointer"
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => setCompModalOpen(true)}
                  className="h-9 px-3.5 rounded-xl bg-[#0066ff] hover:bg-[#0055dd] text-white text-[13px] font-semibold cursor-pointer"
                >
                  + Grant Comp Pro
                </button>
              </>
            )}

            {tab === "controls" && (
              <>
                <button
                  type="button"
                  onClick={() => navigateTab("audit")}
                  className="hidden sm:inline-flex items-center h-9 px-3 rounded-xl border border-[#d5dde8] bg-white hover:bg-[#f6f8fb] text-[13px] font-semibold text-[#0f172a] cursor-pointer"
                >
                  View Audit Log
                </button>
                <button
                  type="button"
                  disabled={savingConfig || !configDirty}
                  onClick={() => void handleSaveControls()}
                  className="h-9 px-4 rounded-xl bg-[#0066ff] hover:bg-[#0055dd] text-white text-[13px] font-semibold disabled:opacity-45 cursor-pointer"
                >
                  {savingConfig ? "Saving…" : "Save Changes"}
                </button>
              </>
            )}

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefreshActive()}
              title="Refresh live data"
              aria-label="Refresh live data"
              className="size-9 rounded-xl border border-[#e6ebf2] bg-white hover:bg-[#f6f8fb] text-[#475569] flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
            >
              <svg
                className={refreshing ? "animate-spin" : ""}
                width={15}
                height={15}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
            </button>
          </div>
        </header>

        {/* Scrollable Content Workspace */}
        <main className="flex-1 overflow-y-auto px-4 py-5 lg:px-7 lg:py-6">
          <div className="max-w-[1380px] mx-auto">
            {tab === "overview" && (
              <AdminOverviewView
                data={overview}
                loading={!overview || Boolean(loadingTab.overview)}
                onNavigate={navigateTab}
              />
            )}

            {tab === "users" && (
              <AdminUsersView
                data={usersData}
                loading={!usersData || Boolean(loadingTab.users)}
                currentAdminId={me?.id ?? ""}
                selectedUserId={selectedUserId}
                onSelectUser={setSelectedUserId}
                onRunAction={handleUserAction}
                compModalOpen={compModalOpen}
                onCloseCompModal={() => setCompModalOpen(false)}
                onOpenCompModal={(uid) => {
                  if (uid) setSelectedUserId(uid);
                  setCompModalOpen(true);
                }}
              />
            )}

            {tab === "billing" && (
              <AdminBillingView
                overview={overview}
                usersData={usersData}
                onInspectUser={(uid) => {
                  setSelectedUserId(uid);
                  navigateTab("users");
                }}
                onOpenCompModal={(uid) => {
                  if (uid) setSelectedUserId(uid);
                  navigateTab("users");
                  setCompModalOpen(true);
                }}
              />
            )}

            {tab === "controls" && (
              <AdminControlsView
                config={config}
                draft={draft}
                onChangeDraft={setDraft}
                onToggleInstant={(field, val) => void handleInstantSwitch(field, val)}
                saving={savingConfig}
                dirty={configDirty}
                onSave={() => void handleSaveControls()}
                onResetDefaults={() =>
                  setDraft((d) => ({
                    ...d,
                    limits: {
                      Free: { ...DAILY_LIMITS.Free },
                      Pro: { ...DAILY_LIMITS.Pro },
                    },
                  }))
                }
                modelRouting={overview?.modelRouting ?? []}
                groupedErrors={healthData?.groupedErrors ?? []}
                onNavigate={navigateTab}
              />
            )}

            {tab === "health" && (
              <AdminHealthView data={healthData} loading={!healthData || Boolean(loadingTab.health)} />
            )}

            {tab === "shares" && (
              <AdminSharesView
                shares={shares}
                loading={shares === null || Boolean(loadingTab.shares)}
                onRevoke={handleRevokeShare}
              />
            )}

            {tab === "audit" && (
              <AdminAuditView data={auditData} loading={auditData === null || Boolean(loadingTab.audit)} />
            )}
          </div>
        </main>
      </div>

      {/* Cmd+K Quick Jump Modal */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] p-4 bg-slate-950/35 backdrop-blur-[1px]"
          onClick={() => setCmdOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Quick search"
            className="w-full max-w-lg rounded-2xl border border-[#e6ebf2] bg-white shadow-[0_24px_60px_-14px_rgba(15,23,42,0.22)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#e6ebf2] flex items-center gap-2.5">
              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth={2}>
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="text"
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Jump to a section or search user email..."
                className="flex-1 text-[14px] text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none"
              />
              <kbd className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[#f3f6fa] text-[#64748b]">
                ESC
              </kbd>
            </div>

            <div className="max-h-[340px] overflow-y-auto p-2 space-y-2">
              {cmdMatchesUsers.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                    Users
                  </div>
                  {cmdMatchesUsers.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setSelectedUserId(u.id);
                        navigateTab("users");
                        setCmdOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#eaf2ff] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-[13px] font-medium text-[#0f172a] truncate">
                        {u.email}
                      </span>
                      <span className="text-[11.5px] font-semibold text-[#0058d8] shrink-0">
                        {u.plan}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div>
                <div className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                  Sections
                </div>
                {(Object.keys(TAB_TITLES) as AdminTab[])
                  .filter((id) =>
                    TAB_TITLES[id].toLowerCase().includes(cmdQuery.trim().toLowerCase())
                  )
                  .map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        navigateTab(id);
                        setCmdOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#eaf2ff] text-[13.5px] font-medium text-[#0f172a] cursor-pointer"
                    >
                      {TAB_TITLES[id]}
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2 max-w-[92vw] sm:max-w-sm"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-4 py-2.5 rounded-xl border shadow-[0_12px_30px_-8px_rgba(15,23,42,0.18)] text-[13px] font-medium flex items-center gap-2.5 bg-white ${
                t.kind === "error"
                  ? "border-[#fecaca] text-[#991b1b]"
                  : t.kind === "success"
                  ? "border-[#a7f3d0] text-[#065f46]"
                  : "border-[#bfdbfe] text-[#0f172a]"
              }`}
            >
              <span
                className={`size-2 rounded-full shrink-0 ${
                  t.kind === "error"
                    ? "bg-[#dc2626]"
                    : t.kind === "success"
                    ? "bg-[#10b981]"
                    : "bg-[#0066ff]"
                }`}
              />
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

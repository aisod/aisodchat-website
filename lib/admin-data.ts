import type { User } from "@supabase/supabase-js";
import { billingEnabled, isCompedPro } from "./billing";
import { getAppConfig, listAuditLog, listSystemErrors, type AppConfig, type ErrorEvent } from "./admin-config";
import type { Metric, Plan, Usage } from "./plans";
import { SHARE_BUCKET, type SharedChat } from "./share";
import { supabaseAdmin } from "./supabase-server";
import { preview, readAllLocalUsage } from "./usage";

export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  initials: string;
  provider: string;
  plan: Plan;
  planSource: "stripe" | "comp" | "free";
  compProUntil: string | null;
  stripeCustomerId: string | null;
  subscriptionStatus: string | null;
  suspended: boolean;
  isAdmin: boolean;
  createdAt: string;
  lastSignInAt: string | null;
  todayUsage: Usage;
  threadCount: number;
  documentCount: number;
  storageBytes: number;
}

export interface ServiceHealthItem {
  id: string;
  name: string;
  status: "operational" | "degraded" | "unconfigured";
  detail: string;
  latencyMs?: number;
}

export interface DailySeriesPoint {
  day: string;
  label: string;
  messages: number;
  images: number;
  voice: number;
  titles: number;
}

export interface AdminOverviewData {
  generatedAt: string;
  kpis: {
    totalUsers: number;
    activeUsers24h: number;
    newUsersToday: number;
    proUsers: number;
    compProUsers: number;
    suspendedUsers: number;
    pastDueCount: number;
    mrrCents: number;
    conversionPct: number;
    requestsToday: number;
    todayByMetric: Usage;
    estCostTodayUsd: number;
    estCostMtdUsd: number;
  };
  dailySeries: DailySeriesPoint[];
  modelSplit: {
    standardChats: number;
    abliteratedChats: number;
    standardPct: number;
    abliteratedPct: number;
  };
  health: ServiceHealthItem[];
  alerts: Array<{ severity: "warn" | "error" | "info"; title: string; detail: string; tab: string }>;
  pendingMigrations: string[];
  config: AppConfig;
  modelRouting: Array<{ slot: string; label: string; model: string; tier: "standard" | "abliterated" | "voice" }>;
}

export interface AdminShareRow {
  id: string;
  path: string;
  ownerId: string;
  ownerEmail: string;
  title: string;
  messageCount: number;
  hasImages: boolean;
  createdAt: string;
  url: string;
}

export const MODEL_ROUTING = [
  { slot: "Aisod 3A (Chat)", label: "Standard chat & tools", model: "deepseek-v4-1-flash-1214", tier: "standard" as const },
  { slot: "3A Abliterated (Chat)", label: "Unfiltered chat", model: "abliteration-abliterated-model-large-flash-v2", tier: "abliterated" as const },
  { slot: "Standard Images / Edit", label: "Aisod 3A visuals", model: "flux-3-1-image · flux-3-1-image-edit", tier: "standard" as const },
  { slot: "Abliterated Images / Edit", label: "Unfiltered visuals", model: "seedream-v5-5 · seedream-v5-5-edit", tier: "abliterated" as const },
  { slot: "Voice TTS", label: "Spoken replies", model: "tts-xai-v1", tier: "voice" as const },
];

// Conservative unit cost estimates (USD) for founder margin tracking.
const EST_UNIT_COST: Record<Metric, number> = {
  messages: 0.0018,
  images: 0.025,
  voice: 0.004,
  titles: 0.0004,
};

interface StripeSubSummary {
  customerId: string;
  status: string;
  unitAmountCents: number;
  interval: string;
}

const g = globalThis as typeof globalThis & {
  __aisodAdminUsersCache?: { rows: AdminUserRow[]; fetchedAt: number; pendingMigrations: string[]; stripeSubs: StripeSubSummary[] };
  __aisodAdminOverviewCache?: { data: AdminOverviewData; fetchedAt: number };
};

const CACHE_TTL_MS = 25_000;

export function clearAdminDataCache() {
  g.__aisodAdminUsersCache = undefined;
  g.__aisodAdminOverviewCache = undefined;
}

function initialsFrom(name: string, email: string): string {
  const src = (name || email.split("@")[0] || "U").trim();
  const parts = src.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

function emptyUsage(): Usage {
  return { messages: 0, images: 0, voice: 0, titles: 0 };
}

function utcDay(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function dayShortLabel(isoDay: string): string {
  const d = new Date(isoDay + "T00:00:00Z");
  return d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}

export function isUserSuspended(user: User): boolean {
  if (user.app_metadata?.suspended === true) return true;
  const bannedUntil = (user as User & { banned_until?: string | null }).banned_until;
  if (bannedUntil && Date.parse(bannedUntil) > Date.now()) return true;
  return false;
}

async function fetchStripeSubscriptions(): Promise<StripeSubSummary[]> {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  const priceId = process.env.STRIPE_PRO_PRICE_ID?.trim();
  if (!key || !priceId) return [];
  try {
    const res = await fetch("https://api.stripe.com/v1/subscriptions?status=all&limit=100", {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        customer: string;
        status: string;
        items?: { data?: Array<{ price?: { id?: string; unit_amount?: number; recurring?: { interval?: string } } }> };
      }>;
    };
    const out: StripeSubSummary[] = [];
    for (const s of json.data ?? []) {
      const item = s.items?.data?.find((i) => i.price?.id === priceId);
      if (!item) continue;
      out.push({
        customerId: typeof s.customer === "string" ? s.customer : "",
        status: s.status,
        unitAmountCents: item.price?.unit_amount ?? 2000,
        interval: item.price?.recurring?.interval ?? "month",
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function listAllAuthUsers(): Promise<User[]> {
  const admin = supabaseAdmin();
  const users: User[] = [];
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data?.users?.length) break;
    users.push(...data.users);
    if (data.users.length < 200) break;
  }
  return users;
}

export async function loadAdminUsers(forceFresh = false): Promise<{
  rows: AdminUserRow[];
  pendingMigrations: string[];
  stripeSubs: StripeSubSummary[];
}> {
  if (!forceFresh && g.__aisodAdminUsersCache && Date.now() - g.__aisodAdminUsersCache.fetchedAt < CACHE_TTL_MS) {
    return {
      rows: g.__aisodAdminUsersCache.rows,
      pendingMigrations: g.__aisodAdminUsersCache.pendingMigrations,
      stripeSubs: g.__aisodAdminUsersCache.stripeSubs,
    };
  }

  const admin = supabaseAdmin();
  const today = utcDay(0);
  const pendingMigrations = new Set<string>();

  // Parallel lightweight metadata queries — NEVER selects message bodies or document contents.
  const [authUsers, stripeSubs, usageRes, threadsRes, docsRes, profilesRes, rootFoldersRes] = await Promise.all([
    listAllAuthUsers(),
    fetchStripeSubscriptions(),
    admin.from("ai_usage").select("user_id,metric,used,day").eq("day", today),
    admin.from("threads").select("id,user_id"),
    admin.from("documents").select("id,user_id"),
    admin.from("profiles").select("id,name"),
    admin.storage.from(SHARE_BUCKET).list("", { limit: 100 }).catch(() => ({ data: null })),
  ]);

  const storageBytesByUser = new Map<string, number>();
  const storageFolders = (rootFoldersRes?.data ?? [])
    .map((f) => f.name)
    .filter((name) => /^[0-9a-f-]{36}$/i.test(name))
    .slice(0, 30);
  if (storageFolders.length > 0) {
    await Promise.all(
      storageFolders.map(async (uid) => {
        try {
          const { data: files } = await admin.storage.from(SHARE_BUCKET).list(uid, { limit: 100 });
          let total = 0;
          for (const f of files ?? []) {
            const sz = Number((f.metadata as { size?: number } | null)?.size ?? 0);
            if (Number.isFinite(sz) && sz > 0) total += sz;
          }
          storageBytesByUser.set(uid, total);
        } catch {
          // ignore storage listing failures per user
        }
      })
    );
  }

  if (usageRes.error) pendingMigrations.add("20261219123557_ai_usage_and_billing.sql");

  const usageByUser = new Map<string, Usage>();
  if (!usageRes.error && usageRes.data) {
    for (const r of usageRes.data as Array<{ user_id: string; metric: Metric; used: number }>) {
      const cur = usageByUser.get(r.user_id) ?? emptyUsage();
      if (r.metric in cur) cur[r.metric] = Number(r.used) || 0;
      usageByUser.set(r.user_id, cur);
    }
  }
  if (preview) {
    for (const [uid, u] of readAllLocalUsage()) {
      const cur = usageByUser.get(uid) ?? emptyUsage();
      usageByUser.set(uid, {
        messages: Math.max(cur.messages, u.messages),
        images: Math.max(cur.images, u.images),
        voice: Math.max(cur.voice, u.voice),
        titles: Math.max(cur.titles, u.titles),
      });
    }
  }

  const threadCounts = new Map<string, number>();
  for (const t of (threadsRes.data ?? []) as Array<{ user_id: string }>) {
    threadCounts.set(t.user_id, (threadCounts.get(t.user_id) ?? 0) + 1);
  }
  const docCounts = new Map<string, number>();
  for (const d of (docsRes.data ?? []) as Array<{ user_id: string }>) {
    docCounts.set(d.user_id, (docCounts.get(d.user_id) ?? 0) + 1);
  }
  const profileNames = new Map<string, string>();
  for (const p of (profilesRes.data ?? []) as Array<{ id: string; name?: string }>) {
    if (p.name) profileNames.set(p.id, p.name);
  }

  const subByCustomer = new Map<string, StripeSubSummary>();
  for (const s of stripeSubs) {
    const existing = subByCustomer.get(s.customerId);
    if (!existing || s.status === "active" || s.status === "trialing") {
      subByCustomer.set(s.customerId, s);
    }
  }

  const adminEmails = new Set(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  const rows: AdminUserRow[] = authUsers.map((u) => {
    const email = (u.email ?? "").toLowerCase();
    const name =
      profileNames.get(u.id) ||
      (typeof u.user_metadata?.name === "string" && u.user_metadata.name) ||
      email.split("@")[0] ||
      "User";
    const stripeCustomerId =
      typeof u.app_metadata?.stripe_customer_id === "string" ? u.app_metadata.stripe_customer_id : null;
    const sub = stripeCustomerId ? subByCustomer.get(stripeCustomerId) : undefined;
    const hasActiveStripe = sub?.status === "active" || sub?.status === "trialing";
    const compActive = isCompedPro(u);
    const compProUntil =
      typeof u.app_metadata?.comp_pro_until === "string" ? u.app_metadata.comp_pro_until : null;
    const plan: Plan = hasActiveStripe || compActive ? "Pro" : "Free";
    const planSource: AdminUserRow["planSource"] = hasActiveStripe
      ? "stripe"
      : compActive
      ? "comp"
      : "free";

    return {
      id: u.id,
      email,
      name,
      initials: initialsFrom(name, email),
      provider: String(u.app_metadata?.provider || "email"),
      plan,
      planSource,
      compProUntil,
      stripeCustomerId,
      subscriptionStatus: sub?.status ?? null,
      suspended: isUserSuspended(u),
      isAdmin: u.app_metadata?.role === "admin" || adminEmails.has(email),
      createdAt: u.created_at ?? "",
      lastSignInAt: u.last_sign_in_at ?? null,
      todayUsage: usageByUser.get(u.id) ?? emptyUsage(),
      threadCount: threadCounts.get(u.id) ?? 0,
      documentCount: docCounts.get(u.id) ?? 0,
      storageBytes: storageBytesByUser.get(u.id) ?? 0,
    };
  });

  // Sort most recently active first
  rows.sort((a, b) => {
    const ta = Date.parse(a.lastSignInAt || a.createdAt) || 0;
    const tb = Date.parse(b.lastSignInAt || b.createdAt) || 0;
    return tb - ta;
  });

  const pending = [...pendingMigrations];
  g.__aisodAdminUsersCache = { rows, fetchedAt: Date.now(), pendingMigrations: pending, stripeSubs };
  return { rows, pendingMigrations: pending, stripeSubs };
}

export async function loadAdminOverview(forceFresh = false): Promise<AdminOverviewData> {
  if (!forceFresh && g.__aisodAdminOverviewCache && Date.now() - g.__aisodAdminOverviewCache.fetchedAt < CACHE_TTL_MS) {
    return g.__aisodAdminOverviewCache.data;
  }

  const admin = supabaseAdmin();
  const dbStart = Date.now();
  const sevenDaysAgo = utcDay(-6);
  const monthStart = utcDay(0).slice(0, 8) + "01";

  const [
    { rows: users, pendingMigrations: userPending, stripeSubs },
    config,
    usageWeekRes,
    usageMonthRes,
    modelSplitRes,
    errorsResult,
    auditResult,
  ] = await Promise.all([
    loadAdminUsers(forceFresh),
    getAppConfig(forceFresh),
    admin.from("ai_usage").select("day,metric,used").gte("day", sevenDaysAgo),
    admin.from("ai_usage").select("metric,used").gte("day", monthStart),
    admin.from("threads").select("model_id").limit(2000),
    listSystemErrors(100),
    listAuditLog(1),
  ]);
  const dbLatencyMs = Date.now() - dbStart;

  const pendingSet = new Set(userPending);
  if (!config.persisted || !errorsResult.persisted || !auditResult.persisted) {
    pendingSet.add("20261219184500_admin_console.sql");
  }

  const now = Date.now();
  const dayAgo = now - 86_400_000;
  const todayStr = utcDay(0);

  let activeUsers24h = 0;
  let newUsersToday = 0;
  let proUsers = 0;
  let compProUsers = 0;
  let suspendedUsers = 0;
  let atFreeImageQuota = 0;
  const todayByMetric = emptyUsage();

  for (const u of users) {
    const lastSeen = Date.parse(u.lastSignInAt || u.createdAt) || 0;
    const usedToday =
      u.todayUsage.messages + u.todayUsage.images + u.todayUsage.voice + u.todayUsage.titles;
    if (lastSeen >= dayAgo || usedToday > 0) activeUsers24h++;
    if (u.createdAt.startsWith(todayStr)) newUsersToday++;
    if (u.plan === "Pro") proUsers++;
    if (u.planSource === "comp") compProUsers++;
    if (u.suspended) suspendedUsers++;
    if (u.plan === "Free" && u.todayUsage.images >= config.limits.Free.images) atFreeImageQuota++;
    todayByMetric.messages += u.todayUsage.messages;
    todayByMetric.images += u.todayUsage.images;
    todayByMetric.voice += u.todayUsage.voice;
    todayByMetric.titles += u.todayUsage.titles;
  }

  let mrrCents = 0;
  let pastDueCount = 0;
  for (const s of stripeSubs) {
    if (s.status === "active" || s.status === "trialing") {
      mrrCents += s.interval === "year" ? Math.round(s.unitAmountCents / 12) : s.unitAmountCents;
    } else if (s.status === "past_due") {
      pastDueCount++;
    }
  }

  const seriesMap = new Map<string, DailySeriesPoint>();
  for (let offset = -6; offset <= 0; offset++) {
    const day = utcDay(offset);
    seriesMap.set(day, { day, label: dayShortLabel(day), messages: 0, images: 0, voice: 0, titles: 0 });
  }
  if (!usageWeekRes.error && usageWeekRes.data) {
    for (const r of usageWeekRes.data as Array<{ day: string; metric: Metric; used: number }>) {
      const point = seriesMap.get(r.day);
      if (point && r.metric in point) point[r.metric] += Number(r.used) || 0;
    }
  }
  // Ensure today's point includes live dev-preview usage as well
  const todayPoint = seriesMap.get(todayStr);
  if (todayPoint) {
    todayPoint.messages = Math.max(todayPoint.messages, todayByMetric.messages);
    todayPoint.images = Math.max(todayPoint.images, todayByMetric.images);
    todayPoint.voice = Math.max(todayPoint.voice, todayByMetric.voice);
    todayPoint.titles = Math.max(todayPoint.titles, todayByMetric.titles);
  }

  const mtdByMetric = emptyUsage();
  if (!usageMonthRes.error && usageMonthRes.data) {
    for (const r of usageMonthRes.data as Array<{ metric: Metric; used: number }>) {
      if (r.metric in mtdByMetric) mtdByMetric[r.metric] += Number(r.used) || 0;
    }
  }
  const calcCost = (u: Usage) =>
    Number(
      (
        u.messages * EST_UNIT_COST.messages +
        u.images * EST_UNIT_COST.images +
        u.voice * EST_UNIT_COST.voice +
        u.titles * EST_UNIT_COST.titles
      ).toFixed(2)
    );
  const estCostTodayUsd = calcCost(todayByMetric);
  const estCostMtdUsd = Math.max(estCostTodayUsd, calcCost(mtdByMetric));

  let standardChats = 0;
  let abliteratedChats = 0;
  for (const t of (modelSplitRes.data ?? []) as Array<{ model_id?: string }>) {
    if (t.model_id === "aisod-3a-uncensored") abliteratedChats++;
    else standardChats++;
  }
  const totalSplit = standardChats + abliteratedChats;
  const standardPct = totalSplit ? Math.round((standardChats / totalSplit) * 100) : 100;
  const abliteratedPct = totalSplit ? 100 - standardPct : 0;

  const recent24hErrors = errorsResult.events.filter((e) => Date.parse(e.createdAt) >= dayAgo);
  const veniceChatErrs = recent24hErrors.filter((e) => e.area === "venice" && e.operation === "chat").length;
  const veniceImgErrs = recent24hErrors.filter(
    (e) => e.area === "venice" && ["generate", "edit", "upscale", "background-remove", "empty-image"].includes(e.operation)
  ).length;

  const health: ServiceHealthItem[] = [
    {
      id: "venice-chat",
      name: "Venice Chat & Tools",
      status: !process.env.VENICE_API_KEY?.trim() ? "unconfigured" : veniceChatErrs > 10 ? "degraded" : "operational",
      detail: !process.env.VENICE_API_KEY?.trim()
        ? "Missing VENICE_API_KEY"
        : veniceChatErrs > 0
        ? `${veniceChatErrs} error${veniceChatErrs === 1 ? "" : "s"} in 24h`
        : "Configured · 0 errors (24h)",
    },
    {
      id: "venice-image",
      name: "Venice Image & Remove BG",
      status: !process.env.VENICE_API_KEY?.trim()
        ? "unconfigured"
        : !config.imagesEnabled
        ? "degraded"
        : veniceImgErrs > 5
        ? "degraded"
        : "operational",
      detail: !config.imagesEnabled
        ? "Paused by admin switch"
        : veniceImgErrs > 0
        ? `${veniceImgErrs} filtered/failed (24h)`
        : "Active · 0 blocks (24h)",
    },
    {
      id: "supabase",
      name: "Supabase Auth & Database",
      status: pendingSet.size > 0 ? "degraded" : "operational",
      detail: pendingSet.size > 0 ? `${dbLatencyMs}ms · ${pendingSet.size} migration pending` : `${dbLatencyMs}ms · Healthy`,
      latencyMs: dbLatencyMs,
    },
    {
      id: "resend-stripe",
      name: "Resend OTP & Stripe Billing",
      status: process.env.RESEND_API_KEY?.trim()
        ? billingEnabled()
          ? "operational"
          : "degraded"
        : "unconfigured",
      detail: `${process.env.RESEND_API_KEY?.trim() ? "Resend ready" : "Resend missing"} · ${
        billingEnabled() ? "Stripe live" : "Free-only mode"
      }`,
    },
  ];

  const alerts: AdminOverviewData["alerts"] = [];
  if (pendingSet.size > 0) {
    alerts.push({
      severity: "error",
      title: `${pendingSet.size} Supabase migration${pendingSet.size === 1 ? "" : "s"} pending`,
      detail: `Apply ${[...pendingSet].join(", ")} before production launch.`,
      tab: "health",
    });
  }
  if (pastDueCount > 0) {
    alerts.push({
      severity: "error",
      title: `${pastDueCount} Stripe Pro renewal${pastDueCount === 1 ? "" : "s"} past due`,
      detail: "Accounts auto-downgrade to Free until card payment succeeds.",
      tab: "billing",
    });
  }
  if (atFreeImageQuota > 0) {
    alerts.push({
      severity: "warn",
      title: `${atFreeImageQuota} Free user${atFreeImageQuota === 1 ? "" : "s"} hit daily image limit`,
      detail: "Strong upgrade signal — inspect under Users & Quotas → At Quota.",
      tab: "users",
    });
  }
  if (!config.signupsEnabled || !config.imagesEnabled || !config.abliteratedEnabled || config.maintenanceBanner) {
    alerts.push({
      severity: "warn",
      title: "One or more platform controls are active",
      detail: "Check Models & Limits to review paused features or maintenance banner.",
      tab: "controls",
    });
  }
  if (alerts.length === 0) {
    alerts.push({
      severity: "info",
      title: "No active incidents",
      detail: "All monitored services and quotas are operating normally.",
      tab: "health",
    });
  }

  const data: AdminOverviewData = {
    generatedAt: new Date().toISOString(),
    kpis: {
      totalUsers: users.length,
      activeUsers24h,
      newUsersToday,
      proUsers,
      compProUsers,
      suspendedUsers,
      pastDueCount,
      mrrCents,
      conversionPct: users.length ? Number(((proUsers / users.length) * 100).toFixed(1)) : 0,
      requestsToday:
        todayByMetric.messages + todayByMetric.images + todayByMetric.voice + todayByMetric.titles,
      todayByMetric,
      estCostTodayUsd,
      estCostMtdUsd,
    },
    dailySeries: [...seriesMap.values()],
    modelSplit: { standardChats, abliteratedChats, standardPct, abliteratedPct },
    health,
    alerts,
    pendingMigrations: [...pendingSet],
    config,
    modelRouting: MODEL_ROUTING,
  };

  g.__aisodAdminOverviewCache = { data, fetchedAt: Date.now() };
  return data;
}

export async function listPublicShares(limit = 60): Promise<AdminShareRow[]> {
  const admin = supabaseAdmin();
  const { rows: users } = await loadAdminUsers();
  const emailById = new Map(users.map((u) => [u.id, u.email]));

  // List top-level user folders in chat-images, then inspect `<uid>/shares/`
  const { data: folders, error } = await admin.storage.from(SHARE_BUCKET).list("", { limit: 200 });
  if (error || !folders?.length) return [];

  const shareFiles: Array<{ uid: string; name: string; path: string; createdAt: string }> = [];
  await Promise.all(
    folders
      .filter((f) => /^[0-9a-f-]{36}$/i.test(f.name))
      .slice(0, 60)
      .map(async (folder) => {
        const { data: files } = await admin.storage
          .from(SHARE_BUCKET)
          .list(`${folder.name}/shares`, { limit: 50, sortBy: { column: "created_at", order: "desc" } });
        for (const f of files ?? []) {
          if (!f.name.endsWith(".json")) continue;
          shareFiles.push({
            uid: folder.name,
            name: f.name,
            path: `${folder.name}/shares/${f.name}`,
            createdAt: f.created_at ?? f.updated_at ?? "",
          });
        }
      })
  );

  shareFiles.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  const top = shareFiles.slice(0, limit);

  const results = await Promise.all(
    top.map(async (f): Promise<AdminShareRow> => {
      const key = f.name.replace(/\.json$/, "");
      const id = `${f.uid}.${key}`;
      let title = "Shared chat";
      let messageCount = 0;
      let hasImages = false;
      let createdAt = f.createdAt;
      try {
        const { data } = await admin.storage.from(SHARE_BUCKET).download(f.path);
        if (data) {
          const parsed = JSON.parse(await data.text()) as SharedChat;
          title = parsed.title || title;
          messageCount = Array.isArray(parsed.messages) ? parsed.messages.length : 0;
          hasImages = Array.isArray(parsed.messages) && parsed.messages.some((m) => Boolean(m.image?.path));
          createdAt = parsed.createdAt || createdAt;
        }
      } catch {
        // Keep storage metadata if JSON unreadable
      }
      return {
        id,
        path: f.path,
        ownerId: f.uid,
        ownerEmail: emailById.get(f.uid) ?? f.uid.slice(0, 8) + "…",
        title,
        messageCount,
        hasImages,
        createdAt,
        url: `/share/${id}`,
      };
    })
  );

  return results;
}

export function groupRecentErrors(events: ErrorEvent[]) {
  const byKey = new Map<string, { area: string; operation: string; kind: string; status: number | null; count: number; latest: string }>();
  for (const e of events) {
    const key = `${e.area}|${e.operation}|${e.kind}|${e.status ?? ""}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += 1;
      if (e.createdAt > existing.latest) existing.latest = e.createdAt;
    } else {
      byKey.set(key, {
        area: e.area,
        operation: e.operation,
        kind: e.kind,
        status: e.status ?? null,
        count: 1,
        latest: e.createdAt,
      });
    }
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count);
}

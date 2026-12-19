import { DAILY_LIMITS, type Metric, type Plan } from "./plans";
import { supabaseAdmin } from "./supabase-server";

export type PlanLimits = Record<Metric, number>;

export interface AppConfig {
  signupsEnabled: boolean;
  imagesEnabled: boolean;
  abliteratedEnabled: boolean;
  maintenanceBanner: string;
  limits: Record<Plan, PlanLimits>;
  updatedAt: string;
  updatedBy: string;
  persisted: boolean;
}

export interface AuditEntry {
  id: string;
  actorEmail: string;
  action: string;
  target: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ErrorEvent {
  id: string;
  area: string;
  operation: string;
  kind: string;
  status?: number | null;
  createdAt: string;
}

export function defaultAppConfig(): AppConfig {
  return {
    signupsEnabled: true,
    imagesEnabled: true,
    abliteratedEnabled: true,
    maintenanceBanner: "",
    limits: {
      Free: { ...DAILY_LIMITS.Free },
      Pro: { ...DAILY_LIMITS.Pro },
    },
    updatedAt: new Date(0).toISOString(),
    updatedBy: "",
    persisted: false,
  };
}

const g = globalThis as typeof globalThis & {
  __aisodConfigCache?: { value: AppConfig; expiresAt: number };
  __aisodMemConfig?: AppConfig;
  __aisodMemAudit?: AuditEntry[];
  __aisodMemErrors?: ErrorEvent[];
};

const CONFIG_TTL_MS = 15_000;

function sanitizeLimit(value: unknown, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(100_000, n);
}

function sanitizePlanLimits(raw: unknown, fallback: PlanLimits): PlanLimits {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    messages: sanitizeLimit(obj.messages, fallback.messages),
    images: sanitizeLimit(obj.images, fallback.images),
    voice: sanitizeLimit(obj.voice, fallback.voice),
    titles: sanitizeLimit(obj.titles, fallback.titles),
  };
}

function rowToConfig(row: Record<string, unknown>): AppConfig {
  return {
    signupsEnabled: row.signups_enabled !== false,
    imagesEnabled: row.images_enabled !== false,
    abliteratedEnabled: row.abliterated_enabled !== false,
    maintenanceBanner: typeof row.maintenance_banner === "string" ? row.maintenance_banner.slice(0, 280) : "",
    limits: {
      Free: sanitizePlanLimits(row.free_limits, DAILY_LIMITS.Free),
      Pro: sanitizePlanLimits(row.pro_limits, DAILY_LIMITS.Pro),
    },
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : new Date().toISOString(),
    updatedBy: typeof row.updated_by === "string" ? row.updated_by : "",
    persisted: true,
  };
}

export function clearConfigCache() {
  g.__aisodConfigCache = undefined;
}

/**
 * Fast, cached runtime config lookup (<1ms on warm cache) so chat/image/auth routes
 * never lag waiting on database reads. Falls back safely if `app_config` is not migrated yet.
 */
export async function getAppConfig(forceFresh = false): Promise<AppConfig> {
  const now = Date.now();
  if (!forceFresh && g.__aisodConfigCache && g.__aisodConfigCache.expiresAt > now) {
    return g.__aisodConfigCache.value;
  }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
    const fallback = g.__aisodMemConfig ?? defaultAppConfig();
    g.__aisodConfigCache = { value: fallback, expiresAt: now + CONFIG_TTL_MS };
    return fallback;
  }
  try {
    const { data, error } = await supabaseAdmin()
      .from("app_config")
      .select("signups_enabled,images_enabled,abliterated_enabled,maintenance_banner,free_limits,pro_limits,updated_at,updated_by")
      .eq("id", "global")
      .maybeSingle();
    if (error || !data) {
      const fallback = g.__aisodMemConfig ?? defaultAppConfig();
      g.__aisodConfigCache = { value: fallback, expiresAt: now + CONFIG_TTL_MS };
      return fallback;
    }
    const cfg = rowToConfig(data as Record<string, unknown>);
    g.__aisodMemConfig = cfg;
    g.__aisodConfigCache = { value: cfg, expiresAt: now + CONFIG_TTL_MS };
    return cfg;
  } catch {
    const fallback = g.__aisodMemConfig ?? defaultAppConfig();
    g.__aisodConfigCache = { value: fallback, expiresAt: now + CONFIG_TTL_MS };
    return fallback;
  }
}

export interface AppConfigPatch {
  signupsEnabled?: boolean;
  imagesEnabled?: boolean;
  abliteratedEnabled?: boolean;
  maintenanceBanner?: string;
  limits?: {
    Free?: Partial<PlanLimits>;
    Pro?: Partial<PlanLimits>;
  };
}

export async function updateAppConfig(
  patch: AppConfigPatch,
  actorEmail: string
): Promise<AppConfig> {
  const current = await getAppConfig(true);
  const next: AppConfig = {
    signupsEnabled: typeof patch.signupsEnabled === "boolean" ? patch.signupsEnabled : current.signupsEnabled,
    imagesEnabled: typeof patch.imagesEnabled === "boolean" ? patch.imagesEnabled : current.imagesEnabled,
    abliteratedEnabled: typeof patch.abliteratedEnabled === "boolean" ? patch.abliteratedEnabled : current.abliteratedEnabled,
    maintenanceBanner:
      typeof patch.maintenanceBanner === "string"
        ? patch.maintenanceBanner.trim().slice(0, 280)
        : current.maintenanceBanner,
    limits: {
      Free: sanitizePlanLimits({ ...current.limits.Free, ...patch.limits?.Free }, current.limits.Free),
      Pro: sanitizePlanLimits({ ...current.limits.Pro, ...patch.limits?.Pro }, current.limits.Pro),
    },
    updatedAt: new Date().toISOString(),
    updatedBy: actorEmail,
    persisted: current.persisted,
  };

  if (process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) {
    try {
      const { error } = await supabaseAdmin()
        .from("app_config")
        .upsert({
          id: "global",
          signups_enabled: next.signupsEnabled,
          images_enabled: next.imagesEnabled,
          abliterated_enabled: next.abliteratedEnabled,
          maintenance_banner: next.maintenanceBanner,
          free_limits: next.limits.Free,
          pro_limits: next.limits.Pro,
          updated_at: next.updatedAt,
          updated_by: actorEmail,
        });
      next.persisted = !error;
    } catch {
      next.persisted = false;
    }
  } else {
    next.persisted = false;
  }

  g.__aisodMemConfig = next;
  g.__aisodConfigCache = { value: next, expiresAt: Date.now() + CONFIG_TTL_MS };
  return next;
}

export async function recordAudit(
  actorEmail: string,
  action: string,
  target = "",
  details: Record<string, unknown> = {}
): Promise<void> {
  const entry: AuditEntry = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    actorEmail,
    action: action.slice(0, 80),
    target: target.slice(0, 160),
    details,
    createdAt: new Date().toISOString(),
  };
  const list = (g.__aisodMemAudit ??= []);
  list.unshift(entry);
  if (list.length > 200) list.length = 200;

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) return;
  try {
    await supabaseAdmin().from("admin_audit_log").insert({
      actor_email: entry.actorEmail,
      action: entry.action,
      target: entry.target,
      details: entry.details,
    });
  } catch {
    // Table may not be migrated yet; in-memory ring buffer retains it for this worker.
  }
}

export async function listAuditLog(limit = 100): Promise<{ entries: AuditEntry[]; persisted: boolean }> {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) {
    try {
      const { data, error } = await supabaseAdmin()
        .from("admin_audit_log")
        .select("id,actor_email,action,target,details,created_at")
        .order("created_at", { ascending: false })
        .limit(Math.min(200, Math.max(1, limit)));
      if (!error && data) {
        return {
          persisted: true,
          entries: data.map((r) => ({
            id: String(r.id),
            actorEmail: String(r.actor_email ?? ""),
            action: String(r.action ?? ""),
            target: String(r.target ?? ""),
            details: (r.details as Record<string, unknown>) ?? {},
            createdAt: String(r.created_at ?? ""),
          })),
        };
      }
    } catch {
      // fall through
    }
  }
  return { persisted: false, entries: (g.__aisodMemAudit ?? []).slice(0, limit) };
}

export function recordSystemErrorLocal(event: Omit<ErrorEvent, "id" | "createdAt">) {
  const list = (g.__aisodMemErrors ??= []);
  list.unshift({
    id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ...event,
    createdAt: new Date().toISOString(),
  });
  if (list.length > 200) list.length = 200;
}

export async function persistSystemError(event: Omit<ErrorEvent, "id" | "createdAt">) {
  recordSystemErrorLocal(event);
  if (process.env.NODE_ENV === "test") return;
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) return;
  try {
    await supabaseAdmin().from("system_errors").insert({
      area: event.area,
      operation: event.operation,
      kind: event.kind,
      status: event.status ?? null,
    });
  } catch {
    // Non-blocking best-effort logging.
  }
}

export async function listSystemErrors(limit = 100): Promise<{ events: ErrorEvent[]; persisted: boolean }> {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) {
    try {
      const { data, error } = await supabaseAdmin()
        .from("system_errors")
        .select("id,area,operation,kind,status,created_at")
        .order("created_at", { ascending: false })
        .limit(Math.min(200, Math.max(1, limit)));
      if (!error && data) {
        return {
          persisted: true,
          events: data.map((r) => ({
            id: String(r.id),
            area: String(r.area ?? ""),
            operation: String(r.operation ?? ""),
            kind: String(r.kind ?? ""),
            status: typeof r.status === "number" ? r.status : null,
            createdAt: String(r.created_at ?? ""),
          })),
        };
      }
    } catch {
      // fall through
    }
  }
  return { persisted: false, events: (g.__aisodMemErrors ?? []).slice(0, limit) };
}

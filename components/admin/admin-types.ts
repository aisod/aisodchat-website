import type { AppConfig, AuditEntry, ErrorEvent } from "@/lib/admin-config";
import type {
  AdminOverviewData,
  AdminShareRow,
  AdminUserRow,
  ServiceHealthItem,
} from "@/lib/admin-data";
import type { Plan, Usage } from "@/lib/plans";

export type AdminTab =
  | "overview"
  | "users"
  | "billing"
  | "controls"
  | "health"
  | "shares"
  | "audit";

export interface AdminMe {
  isAdmin: boolean;
  id: string;
  email: string;
  name: string;
}

export interface AdminUsersPayload {
  users: AdminUserRow[];
  counts: {
    all: number;
    pro: number;
    free: number;
    comp: number;
    quota: number;
    suspended: number;
  };
  limits: Record<Plan, Usage>;
  pendingMigrations: string[];
  billingEnabled: boolean;
}

export interface GroupedErrorRow {
  area: string;
  operation: string;
  kind: string;
  status: number | null;
  count: number;
  latest: string;
}

export interface AdminHealthPayload {
  generatedAt: string;
  health: ServiceHealthItem[];
  pendingMigrations: string[];
  groupedErrors: GroupedErrorRow[];
  recentErrors: ErrorEvent[];
  errorsPersisted: boolean;
}

export interface AdminAuditPayload {
  entries: AuditEntry[];
  persisted: boolean;
}

export interface ToastItem {
  id: number;
  kind: "success" | "error" | "info";
  message: string;
}

export type { AppConfig, AuditEntry, ErrorEvent, AdminOverviewData, AdminShareRow, AdminUserRow, ServiceHealthItem };

export function fmtNumber(n: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}

export function fmtCurrencyCents(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function fmtUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: amount >= 100 ? 0 : 2,
  }).format(amount);
}

export function fmtBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function fmtRelative(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  const diff = Date.now() - ms;
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 30 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function fmtJoinDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

export function fmtShortTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function initialsFor(name: string, email: string): string {
  const src = (name || email || "A").trim();
  const parts = src.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

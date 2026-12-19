-- AisodChat Admin Console: live platform config, audit log, and structured error events.
-- Service-role only: never exposed to anon or authenticated browser clients.

create table if not exists public.app_config (
  id text primary key default 'global' check (id = 'global'),
  signups_enabled boolean not null default true,
  images_enabled boolean not null default true,
  abliterated_enabled boolean not null default true,
  maintenance_banner text not null default '',
  free_limits jsonb not null default '{"messages":30,"images":4,"voice":10,"titles":30}'::jsonb,
  pro_limits jsonb not null default '{"messages":300,"images":40,"voice":100,"titles":300}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

insert into public.app_config (id) values ('global') on conflict (id) do nothing;

alter table public.app_config enable row level security;
revoke all on public.app_config from public, anon, authenticated;
grant select, insert, update on public.app_config to service_role;

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_email text not null,
  action text not null,
  target text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_created_idx
  on public.admin_audit_log (created_at desc);

alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public, anon, authenticated;
grant select, insert on public.admin_audit_log to service_role;

create table if not exists public.system_errors (
  id bigint generated always as identity primary key,
  area text not null,
  operation text not null,
  kind text not null,
  status integer,
  created_at timestamptz not null default now()
);

create index if not exists system_errors_created_idx
  on public.system_errors (created_at desc);

alter table public.system_errors enable row level security;
revoke all on public.system_errors from public, anon, authenticated;
grant select, insert on public.system_errors to service_role;

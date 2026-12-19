-- One counter per account and feature. Only the server can read or spend it.
create table public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  metric text not null check (metric in ('messages', 'images', 'voice', 'titles')),
  day date not null,
  used integer not null check (used > 0),
  primary key (user_id, metric)
);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from public, anon, authenticated;
grant select, insert, update on public.ai_usage to service_role;

-- The conflict update locks the row and rechecks the cap, even across workers.
-- A rejected batch spends nothing. The next UTC day replaces the old count.
create function public.take_ai_usage(p_user uuid, p_metric text, p_units integer, p_limit integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today date := (statement_timestamp() at time zone 'UTC')::date;
  total integer;
begin
  if p_units is null or p_limit is null or p_units < 1 or p_units > p_limit then
    return -1;
  end if;
  insert into public.ai_usage as usage (user_id, metric, day, used)
  values (p_user, p_metric, today, p_units)
  on conflict (user_id, metric) do update
    set day = excluded.day,
        used = case when usage.day < excluded.day then excluded.used
                    else usage.used + excluded.used end
    where usage.day < excluded.day
       or (usage.day = excluded.day and usage.used <= p_limit - excluded.used)
  returning used into total;
  return coalesce(total, -1);
end;
$$;

revoke all on function public.take_ai_usage(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.take_ai_usage(uuid, text, integer, integer) to service_role;

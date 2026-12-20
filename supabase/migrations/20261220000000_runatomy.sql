create extension if not exists pgcrypto;

create table if not exists public.athletes (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references auth.users(id),
  maa text not null unique check (maa ~ '^MAA-ZP-[A-Z0-9]{10}$'),
  name text not null,
  email text,
  age integer,
  height_cm numeric,
  weight_kg numeric,
  pb_5k numeric,
  pb_10k numeric,
  pb_hm numeric,
  pb_m numeric,
  tempo_pace text,
  notes text,
  goals text,
  created_at timestamptz not null default now()
);

create table if not exists public.race_results (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  date date not null,
  event text not null,
  distance_km numeric not null,
  time numeric not null,
  notes text
);

create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  paid boolean not null default false,
  observations text,
  vdot numeric,
  weeks jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.race_tactics (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  total_m integer not null,
  step_m integer not null,
  strategy text,
  goal_time text,
  target_time text,
  vdot numeric,
  splits jsonb not null default '[]'::jsonb,
  published_at timestamptz
);

create table if not exists public.athlete_token_attempts (
  maa text primary key,
  attempts integer not null default 0,
  window_start timestamptz not null default now()
);

alter table public.athletes alter column coach_id set default auth.uid();

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.athletes to authenticated;
grant select, insert, update, delete on table public.race_results to authenticated;
grant select, insert, update, delete on table public.plans to authenticated;
grant select, insert, update, delete on table public.race_tactics to authenticated;
revoke all on table public.athlete_token_attempts from anon, authenticated;

alter table public.athletes enable row level security;
alter table public.race_results enable row level security;
alter table public.plans enable row level security;
alter table public.race_tactics enable row level security;
alter table public.athlete_token_attempts enable row level security;

drop policy if exists "Coach reads own athletes" on public.athletes;
create policy "Coach reads own athletes" on public.athletes for select using (coach_id = auth.uid());
drop policy if exists "Coach inserts own athletes" on public.athletes;
create policy "Coach inserts own athletes" on public.athletes for insert with check (coach_id = auth.uid());
drop policy if exists "Coach updates own athletes" on public.athletes;
create policy "Coach updates own athletes" on public.athletes for update using (coach_id = auth.uid());
drop policy if exists "Coach deletes own athletes" on public.athletes;
create policy "Coach deletes own athletes" on public.athletes for delete using (coach_id = auth.uid());

drop policy if exists "Coach manages race results" on public.race_results;
create policy "Coach manages race results" on public.race_results for all using (
  exists (select 1 from public.athletes a where a.id = athlete_id and a.coach_id = auth.uid())
) with check (
  exists (select 1 from public.athletes a where a.id = athlete_id and a.coach_id = auth.uid())
);

drop policy if exists "Coach manages plans" on public.plans;
create policy "Coach manages plans" on public.plans for all using (
  exists (select 1 from public.athletes a where a.id = athlete_id and a.coach_id = auth.uid())
) with check (
  exists (select 1 from public.athletes a where a.id = athlete_id and a.coach_id = auth.uid())
);

drop policy if exists "Coach manages tactics" on public.race_tactics;
create policy "Coach manages tactics" on public.race_tactics for all using (
  exists (select 1 from public.athletes a where a.id = athlete_id and a.coach_id = auth.uid())
) with check (
  exists (select 1 from public.athletes a where a.id = athlete_id and a.coach_id = auth.uid())
);

create or replace function public.athlete_public_view(p_ma_a text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt athlete_token_attempts%rowtype;
  v_athlete public.athletes%rowtype;
begin
  if p_ma_a !~ '^MAA-ZP-[A-Z0-9]{10}$' then
    return null;
  end if;
  select * into v_attempt from public.athlete_token_attempts where maa = p_ma_a;
  if found and v_attempt.window_start > now() - interval '10 minutes' and v_attempt.attempts >= 20 then
    return null;
  end if;
  insert into public.athlete_token_attempts(maa, attempts, window_start)
  values (p_ma_a, 1, now())
  on conflict (maa) do update set
    attempts = case
      when athlete_token_attempts.window_start <= now() - interval '10 minutes' then 1
      else athlete_token_attempts.attempts + 1
    end,
    window_start = case
      when athlete_token_attempts.window_start <= now() - interval '10 minutes' then now()
      else athlete_token_attempts.window_start
    end;

  select * into v_athlete from public.athletes where maa = p_ma_a;
  if not found then return null; end if;

  return jsonb_build_object(
    'name', v_athlete.name,
    'age', v_athlete.age,
    'height_cm', v_athlete.height_cm,
    'weight_kg', v_athlete.weight_kg,
    'vdot', (select max(vdot) from public.plans where athlete_id = v_athlete.id),
    'plans', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'start_date', p.start_date, 'end_date', p.end_date,
      'observations', p.observations, 'vdot', p.vdot, 'weeks', p.weeks,
      'created_at', p.created_at
    ) order by p.start_date desc) from public.plans p where p.athlete_id = v_athlete.id), '[]'::jsonb),
    'race_tactics', coalesce((select jsonb_agg(to_jsonb(t) - 'id' - 'athlete_id' order by t.published_at desc)
      from public.race_tactics t where t.athlete_id = v_athlete.id and t.published_at is not null), '[]'::jsonb),
    'coach_name', 'Zisis Petsopoulos'
  );
end;
$$;

revoke all on function public.athlete_public_view(text) from public;
grant execute on function public.athlete_public_view(text) to anon, authenticated;

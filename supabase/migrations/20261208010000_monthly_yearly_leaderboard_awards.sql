-- Monthly and yearly leaderboards, and permanent badges for the top 3 of each finished month and year.
--   Boards: "month" (since the 1st, Europe/Berlin), "year" (since 1 January) and "all" (profiles.points).
--           "week" still works so older app versions keep running; the app no longer shows it.
--   Awards: when a month or year is over, places 1 to 3 of that board are stored in
--           public.leaderboard_awards and never recomputed, so they stay on the profile even if
--           contributions are removed later. Admins are not ranked and get no awards.
--   The weekly streak is unchanged.

create or replace function public.leaderboard_period_start(p_period text)
returns timestamptz
language sql
stable
set search_path = public
as $$
  select date_trunc(
           case when p_period in ('week', 'month', 'year') then p_period else 'month' end,
           now() at time zone 'Europe/Berlin'
         ) at time zone 'Europe/Berlin';
$$;

-- Points per non-admin contributor in [p_start, p_end), ranked. Shared by the live boards and the awards.
create or replace function public.leaderboard_window(p_start timestamptz, p_end timestamptz default null)
returns table (user_id uuid, rank bigint, points integer, gap integer, players bigint)
language sql
stable
security definer
set search_path = public
as $$
  with pts as (
    select e.user_id, sum(e.points)::integer as pts
      from public.contribution_events(null, p_start) e
     where p_end is null or e.created_at < p_end
     group by e.user_id
  ),
  ranked as (
    select pr.id, p.pts,
           row_number() over (order by p.pts desc, pr.points desc, pr.id) as rnk,
           lag(p.pts) over (order by p.pts desc, pr.points desc, pr.id) as above,
           count(*) over () as players
      from pts p
      join public.profiles pr on pr.id = p.user_id
     where p.pts > 0
       and not exists (select 1 from public.admin_users a where a.user_id = pr.id)
  )
  select r.id, r.rnk, r.pts, case when r.above is null then null else (r.above - r.pts + 1)::integer end, r.players
    from ranked r;
$$;

create or replace function public.leaderboard_board(p_period text default 'month')
returns table (user_id uuid, rank bigint, points integer, gap integer, players bigint)
language sql
stable
security definer
set search_path = public
as $$
  with ranked as (
    select pr.id, pr.points as pts,
           row_number() over (order by pr.points desc, pr.id) as rnk,
           lag(pr.points) over (order by pr.points desc, pr.id) as above,
           count(*) over () as players
      from public.profiles pr
     where p_period = 'all'
       and pr.points > 0
       and not exists (select 1 from public.admin_users a where a.user_id = pr.id)
  )
  select r.id, r.rnk, r.pts, case when r.above is null then null else (r.above - r.pts + 1)::integer end, r.players
    from ranked r
  union all
  select w.*
    from public.leaderboard_window(public.leaderboard_period_start(p_period)) w
   where p_period <> 'all';
$$;

create or replace function public.get_leaderboard(p_period text default 'month', p_limit integer default 50)
returns table (
  rank bigint,
  user_id uuid,
  display_name text,
  avatar_path text,
  points integer,
  total_points integer,
  points_pending integer,
  is_guide boolean,
  streak_weeks integer,
  is_me boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select b.rank,
         case when auth.uid() is not null then pr.id end,
         coalesce(pr.display_name, 'Cosurfer'),
         case when auth.uid() is not null then pr.avatar_path end,
         b.points,
         pr.points,
         pr.points_pending,
         pr.is_guide,
         coalesce(s.weeks, 0),
         coalesce(pr.id = auth.uid(), false)
    from public.leaderboard_board(case when p_period in ('week', 'month', 'year', 'all') then p_period else 'month' end) b
    join public.profiles pr on pr.id = b.user_id
    left join public.contribution_streaks() s on s.user_id = b.user_id
   where b.rank <= least(greatest(p_limit, 1), 100)
   order by b.rank;
$$;

-- Adds month and year columns; the week columns stay for older app versions.
drop function if exists public.get_my_progress();
create function public.get_my_progress()
returns table (
  streak_weeks integer,
  active_this_week boolean,
  best_streak integer,
  week_points integer,
  week_rank bigint,
  week_gap integer,
  week_players bigint,
  all_rank bigint,
  all_gap integer,
  all_players bigint,
  ranked boolean,
  month_points integer,
  month_rank bigint,
  month_gap integer,
  month_players bigint,
  year_points integer,
  year_rank bigint,
  year_gap integer,
  year_players bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (select auth.uid() as uid),
  wk as (select * from public.leaderboard_board('week')),
  mo as (select * from public.leaderboard_board('month')),
  yr as (select * from public.leaderboard_board('year')),
  al as (select * from public.leaderboard_board('all')),
  mine as (
    select e.created_at, e.points
      from me, public.contribution_events(me.uid, public.leaderboard_period_start('year')) e
  )
  select coalesce(s.weeks, 0),
         coalesce(s.active_this_week, false),
         coalesce(s.best, 0),
         coalesce((select sum(x.points) from mine x where x.created_at >= public.leaderboard_period_start('week')), 0)::integer,
         w.rank,
         w.gap,
         coalesce((select max(x.players) from wk x), 0),
         a.rank,
         a.gap,
         coalesce((select max(x.players) from al x), 0),
         not exists (select 1 from public.admin_users u where u.user_id = me.uid),
         coalesce((select sum(x.points) from mine x where x.created_at >= public.leaderboard_period_start('month')), 0)::integer,
         m.rank,
         m.gap,
         coalesce((select max(x.players) from mo x), 0),
         coalesce((select sum(x.points) from mine x), 0)::integer,
         y.rank,
         y.gap,
         coalesce((select max(x.players) from yr x), 0)
    from me
    left join public.contribution_streaks(me.uid) s on true
    left join wk w on w.user_id = me.uid
    left join mo m on m.user_id = me.uid
    left join yr y on y.user_id = me.uid
    left join al a on a.user_id = me.uid
   where me.uid is not null;
$$;

-- Permanent top-3 badges.
create table if not exists public.leaderboard_awards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  period text not null check (period in ('month', 'year')),
  -- First day of the month or year, in Berlin time.
  period_start date not null,
  rank smallint not null check (rank between 1 and 3),
  points integer not null,
  created_at timestamptz not null default now(),
  unique (period, period_start, rank),
  unique (period, period_start, user_id)
);

create index if not exists leaderboard_awards_user_idx on public.leaderboard_awards (user_id, period_start desc);

alter table public.leaderboard_awards enable row level security;
revoke all on public.leaderboard_awards from anon, authenticated;
grant select on public.leaderboard_awards to anon, authenticated;
drop policy if exists "Awards are public" on public.leaderboard_awards;
create policy "Awards are public" on public.leaderboard_awards for select using (true);

-- Awards every finished month and year that has no awards yet. Safe to run any number of times.
create or replace function public.award_leaderboard_badges()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_first date;
  v_now date := (now() at time zone 'Europe/Berlin')::date;
  v_period text;
  v_start date;
  v_end date;
  v_added integer := 0;
  v_rows integer;
begin
  select min(e.created_at at time zone 'Europe/Berlin')::date into v_first from public.contribution_events() e;
  if v_first is null then
    return 0;
  end if;

  foreach v_period in array array['month', 'year'] loop
    v_start := date_trunc(v_period, v_first)::date;
    loop
      v_end := (v_start + case when v_period = 'month' then interval '1 month' else interval '1 year' end)::date;
      exit when v_end > v_now;
      if not exists (select 1 from public.leaderboard_awards a where a.period = v_period and a.period_start = v_start) then
        insert into public.leaderboard_awards (user_id, period, period_start, rank, points)
        select w.user_id, v_period, v_start, w.rank, w.points
          from public.leaderboard_window(
                 v_start::timestamp at time zone 'Europe/Berlin',
                 v_end::timestamp at time zone 'Europe/Berlin'
               ) w
         where w.rank <= 3
        on conflict do nothing;
        get diagnostics v_rows = row_count;
        v_added := v_added + v_rows;
      end if;
      v_start := v_end;
    end loop;
  end loop;
  return v_added;
end;
$$;

create or replace function public.get_profile_awards(p_user uuid)
returns table (period text, period_start date, rank smallint, points integer)
language sql
stable
security definer
set search_path = public
as $$
  select a.period, a.period_start, a.rank, a.points
    from public.leaderboard_awards a
   where a.user_id = p_user
   order by a.period_start desc, case when a.period = 'year' then 0 else 1 end, a.rank;
$$;

revoke all on function public.leaderboard_window(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.leaderboard_board(text) from public, anon, authenticated;
revoke all on function public.award_leaderboard_badges() from public, anon, authenticated;
grant execute on function public.leaderboard_period_start(text) to anon, authenticated;
grant execute on function public.get_leaderboard(text, integer) to anon, authenticated;
grant execute on function public.get_profile_awards(uuid) to anon, authenticated;
revoke all on function public.get_my_progress() from public, anon;
grant execute on function public.get_my_progress() to authenticated;

-- Hand out badges for the months and years that are already over.
select public.award_leaderboard_badges();

-- 00:10 UTC is already the 1st in Berlin, summer and winter. Daily, so a missed run catches up the next day.
select cron.unschedule('cosurfing-leaderboard-awards')
 where exists (select 1 from cron.job where jobname = 'cosurfing-leaderboard-awards');
select cron.schedule('cosurfing-leaderboard-awards', '10 0 * * *', $$select public.award_leaderboard_badges()$$);

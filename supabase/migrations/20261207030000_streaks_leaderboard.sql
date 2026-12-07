-- Streaks and a contributor leaderboard, on top of the existing points (no new currency).
--   Streak: weeks in a row (Monday to Sunday, Europe/Berlin) with at least one contribution.
--           A streak whose last week is the previous week is still alive until Sunday night.
--   Leaderboard: "this week" (points of contributions made since Monday) and "all time"
--           (profiles.points). Admins are not ranked.
-- Contributions and their points follow contribution_totals(): visible or pending reviews,
-- approved or pending photos, suggestions, facts, menus and offers, and visible speed tests.

create or replace function public.contribution_events(p_user uuid default null, p_since timestamptz default null)
returns table (user_id uuid, created_at timestamptz, points integer)
language sql
stable
security definer
set search_path = public
as $$
  select r.user_id, r.created_at, public.review_points(r.body) + case when r.first_on_place then 5 else 0 end
    from public.reviews r
   where r.status in ('visible', 'pending') and (p_user is null or r.user_id = p_user) and (p_since is null or r.created_at >= p_since)
  union all
  select ph.uploaded_by, ph.created_at, 5
    from public.place_photos ph
   where ph.uploaded_by is not null and ph.status in ('approved', 'pending')
     and (p_user is null or ph.uploaded_by = p_user) and (p_since is null or ph.created_at >= p_since)
  union all
  select s.user_id, s.created_at, 5
    from public.place_suggestions s
   where s.user_id is not null and s.status in ('approved', 'pending')
     and (p_user is null or s.user_id = p_user) and (p_since is null or s.created_at >= p_since)
  union all
  select t.user_id, t.created_at, 5
    from public.speed_tests t
   where t.user_id is not null and t.status = 'visible'
     and (p_user is null or t.user_id = p_user) and (p_since is null or t.created_at >= p_since)
  union all
  select f.user_id, f.created_at, 2
    from public.place_facts f
   where f.user_id is not null and f.status in ('approved', 'pending')
     and (p_user is null or f.user_id = p_user) and (p_since is null or f.created_at >= p_since)
  union all
  select m.user_id, m.created_at, 5
    from public.place_menus m
   where m.user_id is not null and m.status in ('approved', 'pending')
     and (p_user is null or m.user_id = p_user) and (p_since is null or m.created_at >= p_since)
  union all
  select o.user_id, o.created_at, 2
    from public.place_offers o
   where o.user_id is not null and o.status in ('approved', 'pending')
     and (p_user is null or o.user_id = p_user) and (p_since is null or o.created_at >= p_since);
$$;

-- Monday 00:00 in Berlin of the current week.
create or replace function public.leaderboard_week_start()
returns timestamptz
language sql
stable
set search_path = public
as $$
  select date_trunc('week', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
$$;

create or replace function public.contribution_streaks(p_user uuid default null)
returns table (user_id uuid, weeks integer, active_this_week boolean, best integer)
language sql
stable
security definer
set search_path = public
as $$
  with w as (
    select distinct e.user_id, date_trunc('week', e.created_at at time zone 'Europe/Berlin')::date as wk
      from public.contribution_events(p_user) e
  ),
  runs as (
    select g.user_id, max(g.wk) as last_wk, count(*)::integer as len
      from (
        select w.user_id, w.wk, w.wk - (row_number() over (partition by w.user_id order by w.wk))::integer * 7 as grp
          from w
      ) g
     group by g.user_id, g.grp
  ),
  cur as (
    select date_trunc('week', now() at time zone 'Europe/Berlin')::date as wk
  )
  select r.user_id,
         coalesce(max(r.len) filter (where r.last_wk >= cur.wk - 7), 0)::integer,
         coalesce(bool_or(r.last_wk = cur.wk), false),
         max(r.len)::integer
    from runs r
   cross join cur
   group by r.user_id, cur.wk;
$$;

-- Ranked contributors with more than 0 points in the period. gap = points needed to pass the
-- person directly above (null for first place).
create or replace function public.leaderboard_board(p_period text default 'week')
returns table (user_id uuid, rank bigint, points integer, gap integer, players bigint)
language sql
stable
security definer
set search_path = public
as $$
  with week as (
    select e.user_id, sum(e.points)::integer as pts
      from public.contribution_events(null, public.leaderboard_week_start()) e
     group by e.user_id
  ),
  board as (
    select pr.id,
           case when p_period = 'all' then pr.points else coalesce(w.pts, 0) end as pts,
           pr.points as total
      from public.profiles pr
      left join week w on w.user_id = pr.id
     where not exists (select 1 from public.admin_users a where a.user_id = pr.id)
  ),
  ranked as (
    select b.id, b.pts,
           row_number() over (order by b.pts desc, b.total desc, b.id) as rnk,
           lag(b.pts) over (order by b.pts desc, b.total desc, b.id) as above,
           count(*) over () as players
      from board b
     where b.pts > 0
  )
  select r.id, r.rnk, r.pts, case when r.above is null then null else (r.above - r.pts + 1)::integer end, r.players
    from ranked r;
$$;

create or replace function public.get_leaderboard(p_period text default 'week', p_limit integer default 50)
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
    from public.leaderboard_board(case when p_period = 'all' then 'all' else 'week' end) b
    join public.profiles pr on pr.id = b.user_id
    left join public.contribution_streaks() s on s.user_id = b.user_id
   where b.rank <= least(greatest(p_limit, 1), 100)
   order by b.rank;
$$;

create or replace function public.get_my_progress()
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
  ranked boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (select auth.uid() as uid),
  wk as (select * from public.leaderboard_board('week')),
  al as (select * from public.leaderboard_board('all'))
  select coalesce(s.weeks, 0),
         coalesce(s.active_this_week, false),
         coalesce(s.best, 0),
         coalesce((select sum(e.points) from public.contribution_events(me.uid, public.leaderboard_week_start()) e), 0)::integer,
         w.rank,
         w.gap,
         coalesce((select max(x.players) from wk x), 0),
         a.rank,
         a.gap,
         coalesce((select max(x.players) from al x), 0),
         not exists (select 1 from public.admin_users u where u.user_id = me.uid)
    from me
    left join public.contribution_streaks(me.uid) s on true
    left join wk w on w.user_id = me.uid
    left join al a on a.user_id = me.uid
   where me.uid is not null;
$$;

revoke all on function public.contribution_events(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.contribution_streaks(uuid) from public, anon, authenticated;
revoke all on function public.leaderboard_board(text) from public, anon, authenticated;
grant execute on function public.leaderboard_week_start() to anon, authenticated;
grant execute on function public.get_leaderboard(text, integer) to anon, authenticated;
revoke all on function public.get_my_progress() from public, anon;
grant execute on function public.get_my_progress() to authenticated;

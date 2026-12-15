-- Removes the contributor leaderboard, weekly streaks, the monthly/yearly leaderboard awards and
-- the Cosurfing Plus subscription. Points and levels stay.
--
-- Plus is gone: everything it unlocked is now open to every signed-in member. Instead of rewriting
-- every ranking and review function, is_plus() now means "signed in"; it no longer reads
-- entitlements. So members read every review text (no daily unlock limit) and see full café covers.
-- Visitors without an account are gated exactly as before.

-- Leaderboard, streaks and awards ---------------------------------------------------------------

do $$
begin
  if exists (select 1 from cron.job where jobname = 'cosurfing-leaderboard-awards') then
    perform cron.unschedule('cosurfing-leaderboard-awards');
  end if;
end
$$;

drop function if exists public.get_profile_awards(uuid);
drop function if exists public.award_leaderboard_badges();
drop function if exists public.leaderboard_window(timestamptz, timestamptz);
drop function if exists public.get_my_progress();
drop function if exists public.get_leaderboard(text, integer);
drop function if exists public.leaderboard_board(text);
drop function if exists public.contribution_streaks(uuid);
drop function if exists public.leaderboard_week_start();
drop function if exists public.contribution_events(uuid, timestamptz);
drop table if exists public.leaderboard_awards;

-- Cosurfing Plus ----------------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from cron.job where jobname = 'cosurfing-purge-cancellations') then
    perform cron.unschedule('cosurfing-purge-cancellations');
  end if;
end
$$;

drop function if exists public.purge_expired_cancellations();
drop table if exists public.cancellation_requests;

create or replace function public.is_plus(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- Plus was removed: every signed-in member gets what Plus used to unlock.
  select uid is not null;
$$;

drop table if exists public.entitlements;

-- Check-ins: a member says they stayed (or will stay) at a place or a pop-up for some dates, so others
-- can see who has been there, who is there now and who is going. Rows are written by their owner through
-- RLS; everyone reads them through get_check_ins, which only names people to signed-in visitors.

create table public.check_ins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  place_id uuid references public.places (id) on delete cascade,
  retreat_id uuid references public.retreats (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  note text check (note is null or char_length(note) <= 280),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint check_ins_target_check check ((place_id is null) <> (retreat_id is null)),
  constraint check_ins_dates_check check (ends_on >= starts_on),
  constraint check_ins_length_check check (ends_on - starts_on <= 366),
  constraint check_ins_start_check check (starts_on >= date '2000-01-01')
);

create index check_ins_place_idx on public.check_ins (place_id, ends_on) where place_id is not null;
create index check_ins_retreat_idx on public.check_ins (retreat_id) where retreat_id is not null;
create index check_ins_user_idx on public.check_ins (user_id, starts_on desc);
-- One entry per person and pop-up; a place can be visited many times.
create unique index check_ins_user_retreat_idx on public.check_ins (user_id, retreat_id) where retreat_id is not null;

create trigger check_ins_updated_at
  before update on public.check_ins
  for each row execute function public.set_updated_at();

-- Only published targets, and no plans more than two years ahead.
create or replace function public.check_ins_validate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.starts_on > current_date + 730 then
    raise exception 'Check-ins can start at most two years ahead.';
  end if;
  if new.place_id is not null
     and not exists (select 1 from public.places p where p.id = new.place_id and p.status = 'published') then
    raise exception 'This place is not listed.';
  end if;
  if new.retreat_id is not null
     and not exists (select 1 from public.retreats r where r.id = new.retreat_id and r.published) then
    raise exception 'This pop-up is not listed.';
  end if;
  new.note := nullif(btrim(new.note), '');
  return new;
end;
$$;

create trigger check_ins_validate
  before insert or update on public.check_ins
  for each row execute function public.check_ins_validate();

revoke all on function public.check_ins_validate() from public, anon, authenticated;

alter table public.check_ins enable row level security;

create policy "read own check-ins" on public.check_ins
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "create own check-ins" on public.check_ins
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "update own check-ins" on public.check_ins
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "delete own check-ins" on public.check_ins
  for delete to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));

grant select, insert, update, delete on public.check_ins to authenticated;

-- Everyone who checked in to a place or a pop-up. Visitors without an account get the rows (so the page can
-- count who has been, who is there and who is going) without names or faces.
create or replace function public.get_check_ins(p_place_id uuid default null, p_retreat_id uuid default null)
returns table (
  id uuid,
  user_id uuid,
  display_name text,
  avatar_path text,
  starts_on date,
  ends_on date,
  note text,
  is_own boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id,
         case when auth.uid() is not null then c.user_id end,
         case when auth.uid() is not null then coalesce(pr.display_name, 'Cosurfer') end,
         case when auth.uid() is not null then pr.avatar_path end,
         c.starts_on,
         c.ends_on,
         case when auth.uid() is not null then c.note end,
         coalesce(c.user_id = auth.uid(), false),
         c.created_at
    from public.check_ins c
    left join public.profiles pr on pr.id = c.user_id
   where (p_place_id is not null or p_retreat_id is not null)
     and (p_place_id is null or c.place_id = p_place_id)
     and (p_retreat_id is null or c.retreat_id = p_retreat_id)
   order by c.starts_on desc
   limit 500;
$$;

grant execute on function public.get_check_ins(uuid, uuid) to anon, authenticated;

-- A member's check-ins for their public profile; only signed-in visitors see where someone has been.
create or replace function public.get_profile_check_ins(p_user uuid)
returns table (
  id uuid,
  kind text,
  slug text,
  name text,
  location text,
  starts_on date,
  ends_on date
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id,
         case when c.place_id is not null then 'place' else 'retreat' end,
         coalesce(p.slug, r.slug),
         coalesce(p.name, r.name),
         coalesce(ci.name, r.location_name),
         c.starts_on,
         c.ends_on
    from public.check_ins c
    left join public.places p on p.id = c.place_id and p.status = 'published'
    left join public.cities ci on ci.id = p.city_id
    left join public.retreats r on r.id = c.retreat_id and r.published
   where auth.uid() is not null
     and c.user_id = p_user
     and (p.id is not null or r.id is not null)
   order by c.starts_on desc
   limit 200;
$$;

grant execute on function public.get_profile_check_ins(uuid) to anon, authenticated;

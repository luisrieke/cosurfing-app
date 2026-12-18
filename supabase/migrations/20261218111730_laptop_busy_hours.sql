-- Laptop hours can mark busy hours: {"mode":"specific","ranges":[[480,1080]],"busy":[[720,840]]}.
-- "busy" is the part of "ranges" where laptops are fine but the place is busy (light green dots on
-- the place page). It is optional and does not change when laptops count as welcome.

create or replace function public.laptop_hours_valid(p jsonb)
returns boolean
language sql
immutable
parallel safe
set search_path = public
as $$
  select coalesce(
    jsonb_typeof(p) = 'object'
    and (
      select coalesce(bool_and(
               k in ('mo', 'tu', 'we', 'th', 'fr', 'sa', 'su')
               and jsonb_typeof(p -> k) = 'object'
               and case p -> k ->> 'mode'
                     when 'specific' then (select bool_and(kk in ('mode', 'ranges', 'busy')) from jsonb_object_keys(p -> k) kk)
                                          and public.hour_intervals_valid(p -> k -> 'ranges')
                                          and jsonb_array_length(p -> k -> 'ranges') > 0
                                          and (not (p -> k ? 'busy')
                                               or (public.hour_intervals_valid(p -> k -> 'busy')
                                                   and jsonb_array_length(p -> k -> 'busy') > 0))
                     when 'all' then (select count(*) from jsonb_object_keys(p -> k)) = 1
                     when 'none' then (select count(*) from jsonb_object_keys(p -> k)) = 1
                     when 'unknown' then (select count(*) from jsonb_object_keys(p -> k)) = 1
                     else false
                   end
             ), true)
        from jsonb_object_keys(p) k
    ),
    false
  );
$$;

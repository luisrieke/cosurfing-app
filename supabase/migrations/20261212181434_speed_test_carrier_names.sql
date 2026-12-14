-- Mobile data tests now pick the carrier from a standard list (src/lib/carriers.ts). Carriers typed
-- in before that are merged into the standard names.
update public.speed_tests
   set carrier = case lower(btrim(regexp_replace(carrier, '\s*\(.*?\)\s*', ' ', 'g')))
                   when 'free mobile' then 'Free'
                   when 'free' then 'Free'
                   when 'telekom' then 'Telekom'
                   when 'deutsche telekom' then 'Telekom'
                   when 'vodafone' then 'Vodafone'
                   when 'o2' then 'O2'
                   when '1&1' then '1&1'
                   when '1und1' then '1&1'
                   else carrier
                 end
 where carrier is not null;

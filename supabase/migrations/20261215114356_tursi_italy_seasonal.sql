-- Tursi Digital Nomads only runs dated pop-up chapters (about three weeks each), never a coliving open all year.
update public.places
set season = 'seasonal',
    season_note = coalesce(season_note, 'Pop-up coliving chapters of about three weeks on set dates; not open all year')
where category = 'coliving'
  and website ilike 'https://tursidigitalnomads.pro%'
  and season is distinct from 'seasonal';

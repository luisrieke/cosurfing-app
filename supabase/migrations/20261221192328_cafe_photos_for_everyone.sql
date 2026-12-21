-- Cafe full photos are no longer a Plus perk: rankings, place cards and collections return every
-- place's full photo paths to everyone, so lists and collection stories stop showing blurred
-- previews for cafes. Each function keeps its live definition with only the
-- `case when <x>.category <> 'cafe' or public.is_plus() or public.is_admin() then <path> end`
-- guard replaced by the path itself. Idempotent.

do $$
declare
  f regprocedure;
  def text;
  fixed text;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'get_global_ranking', 'get_area_ranking', 'get_city_ranking', 'get_country_ranking',
         'get_place_cards', 'get_collection', 'get_user_collections'
       )
  loop
    def := pg_get_functiondef(f);
    fixed := regexp_replace(
      def,
      'case when \w+\.category <> ''cafe'' or public\.is_plus\(\) or public\.is_admin\(\) then (\w+\.full_path) end',
      '\1',
      'g'
    );
    if fixed <> def then
      execute fixed;
    end if;
  end loop;
end;
$$;

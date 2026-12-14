-- Leftovers of 20261212190000: triple-encoded "&amp;amp;" and Greek letters ("&kappa;&omicron;&iota;&nu;ό").

alter table public.places disable trigger places_updated_at;

do $$
declare
  greek constant text[] := array['alpha','beta','gamma','delta','epsilon','zeta','eta','theta','iota','kappa','lambda',
    'mu','nu','xi','omicron','pi','rho','sigma','tau','upsilon','phi','chi','psi','omega'];
  i int;
  lower_code int;
begin
  for i in 1..array_length(greek, 1) loop
    lower_code := 945 + (i - 1) + case when i >= 18 then 1 else 0 end;
    update public.places
       set web_facts = replace(replace(web_facts::text,
             '&' || greek[i] || ';', chr(lower_code)),
             '&' || initcap(greek[i]) || ';', chr(lower_code - 32))::jsonb
     where web_facts::text ~ ('&' || greek[i] || ';|&' || initcap(greek[i]) || ';');
  end loop;
end $$;

update public.places
   set web_facts = replace(replace(replace(web_facts::text, '&sigmaf;', 'ς'), '&infin;', '∞'), '&amp;amp;', '&')::jsonb
 where web_facts::text ~ '&(sigmaf|infin|amp;amp);';

update public.places
   set web_facts = replace(web_facts::text, '&amp;', '&')::jsonb
 where web_facts::text like '%&amp;%';

alter table public.places enable trigger places_updated_at;

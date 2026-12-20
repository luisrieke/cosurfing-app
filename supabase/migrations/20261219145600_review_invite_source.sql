-- Reviews written after opening a member's invite link (/place/<slug>/invite/<user id>).
alter table public.reviews drop constraint if exists reviews_source_check;
alter table public.reviews add constraint reviews_source_check check (
  source is null or source in ('form', 'quick', 'welcome', 'email_prompt', 'email_live', 'venue', 'invite')
);

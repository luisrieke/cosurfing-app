-- 1) Tuechtig (Berlin-Wedding): details confirmed by the venue (Ina Cissé, manager) by email on
--    2026-11-27, replacing the OpenStreetMap "09:00-19:00 daily":
--    Oudenarder Straße 16, Eingang/Haus D06, 13347 Berlin. Mo-Th 09:00-18:00, Fr 09:00-16:00.
--    Day ticket 15 € (+ VAT) without membership; please register by phone or email first, because
--    rooms are often booked for events, so spontaneous seats are not guaranteed. Free Wi-Fi for all
--    guests, no separate guest logins. Outlets were not answered, so they stay unknown.
--    Phone from the venue's signature: +49 30 22 45 34 61. Fields are locked against the crawler.
-- 2) place_booking_requests: log of seat requests sent through the Cosurfing booking form (Tally
--    webhook -> edge function booking-request -> email to the venue). Admin read only.
-- Idempotent.

update public.places set
  address = 'Oudenarder Straße 16, Eingang D06, 13347 Berlin',
  opening_hours = 'Mo-Th 09:00-18:00; Fr 09:00-16:00',
  hours = '{"mo":[[540,1080]],"tu":[[540,1080]],"we":[[540,1080]],"th":[[540,1080]],"fr":[[540,960]],"sa":[],"su":[]}'::jsonb,
  hours_source = 'venue',
  day_pass_price_cents = 1500,
  access = 'registration',
  access_note = 'Tagesticket 15 € (+ MwSt.), auch ohne Mitgliedschaft. Bitte vorher per Telefon oder E-Mail anmelden – wegen Events nicht immer spontan Plätze frei.',
  wifi = 'yes',
  internet_fee = 'no',
  phone = '+49 30 22453461',
  last_verified_at = date '2026-11-27',
  locked_fields = array(select distinct unnest(locked_fields || array[
    'address', 'opening_hours', 'hours', 'day_pass_price_cents', 'access', 'access_note', 'wifi', 'internet_fee', 'phone'
  ]))
where slug = 'tuechtig-berlin';

update public.place_contacts pc set
  phone = '+49 30 22453461',
  sources = pc.sources || '{"phone":{"source":"venue","url":null},"email":{"source":"venue","url":null}}'::jsonb
from public.places p
where p.id = pc.place_id and p.slug = 'tuechtig-berlin';

create table if not exists public.place_booking_requests (
  id uuid primary key default gen_random_uuid(),
  submission_id text not null unique,
  place_id uuid not null references public.places (id) on delete cascade,
  form_id text not null default '',
  guest_name text not null,
  guest_email text not null,
  guest_phone text,
  requested_date date,
  duration text,
  people text,
  message text,
  forwarded_to text,
  created_at timestamptz not null default now()
);

create index if not exists place_booking_requests_place_idx
  on public.place_booking_requests (place_id, created_at desc);

alter table public.place_booking_requests enable row level security;

drop policy if exists "admins read booking requests" on public.place_booking_requests;
create policy "admins read booking requests" on public.place_booking_requests
  for select to authenticated
  using ((select public.is_admin()));

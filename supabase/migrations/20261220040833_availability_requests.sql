-- "Check availability" on coworking pages (Tally form WJoVja → edge function booking-request):
-- the request goes to the venue's email address and a copy to Luis.

-- What the guest asked for (day pass, flex desk, fixed desk, private office, meeting room).
alter table public.place_booking_requests add column if not exists request_type text
  check (request_type is null or char_length(request_type) <= 60);

create index if not exists place_booking_requests_guest_idx
  on public.place_booking_requests (guest_email, created_at desc);

-- Signing secret of the Tally webhooks, kept in Vault so it can be rotated without a redeploy.
-- Only the edge function (service role) can read it.
create or replace function public.tally_signing_secret()
returns text
language sql
stable
security definer
set search_path = public, vault
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'tally_signing_secret' limit 1;
$$;

revoke all on function public.tally_signing_secret() from public, anon, authenticated;
grant execute on function public.tally_signing_secret() to service_role;

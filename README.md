# Cosurfing

The best places to work in every big city, ranked. Every city with 500,000+ inhabitants plus curated nomad hotspots (~1,080 cities) gets a ranking of coworking spaces, laptop‑friendly cafés and libraries, with hard facts (measured Wi‑Fi speed, outlets, calls, day pass price, opening hours) and reviews from people who work there.

Anyone can see the rankings, scores and hard facts. Review texts, detail ratings and the speed test history need a free account.

One Expo codebase for **web (cosurfing.app), iOS and Android**. Supabase for data, auth and photos; Resend for email.

## Stack

| Layer | Choice |
| --- | --- |
| App | Expo SDK 58, React Native, TypeScript, Expo Router (typed routes, SPA web output) |
| Map | MapLibre GL + OpenFreeMap tiles on web, `react-native-maps` on native (Apple Maps / Google Maps) |
| Backend | Supabase: Postgres + RLS, Auth (email OTP), Storage, Edge Functions (Deno) |
| Email | Resend (REST API from Edge Functions) |
| Hosting | Netlify (`netlify.toml`), EAS for app builds |

## Project layout

```
app/                     Expo Router routes
  index.tsx              Home: all cities as cards (search, continent, sort), nomads.com style
  [city]/index.tsx       City ranking (list first, optional map); unknown city → waiting list
  country/[country]/     Country page (/country/sri-lanka, /country/sri-lanka/coworkings): best places of
                         every town in the country, region filter, town list, share link (get_country,
                         get_country_ranking); countries are found by the search and on the map
  area/[area]/           Area page (/area/bali, /area/sri-lanka-south-coast, /area/southern-province-sri-lanka):
                         the same page for an island, a curated travel region (public.areas) or a province /
                         state from cities.region (slug "<region>-<country>"); opened from the search
                         (get_area, get_area_ranking, get_area_cities, list_areas)
  place/[slug]/          Place profile (score, hard facts, website facts, reviews, speed test), review form, report
                         + "Who’s been here" check-ins (dates at a place or a pop-up: here now, going, been here)
                         + invite links: after a review (and on the place page once reviewed) members share
                         /place/<slug>/invite/<their id> to their group chat (share sheet or WhatsApp); it opens
                         "<first name> invited you to review <place>" with a link preview to match (seo.ts) and
                         reviews started there are saved with source 'invite'. The same sheet lets them pick members
                         on Cosurfing (people they follow or who follow them, anyone by name), who get an email
                         "<name> asked you to review <place>" with a link to the review form (public.review_invites,
                         search_review_invitees, invite_to_review; at most 20 per place and sender, 50 a day per
                         sender, 3 a day per recipient; email type 'review_invite' in /account/emails)
  feed.tsx               Community feed: new photos, reviews, retreat reviews and speed tests from members, newest
                         first; one post per member, place (or retreat) and day (get_feed). Signed-out visitors see
                         anonymous posts without texts or speed tests, like on place pages. Signed-in members land
                         on "Following": their own timeline with the places the people they follow discover plus
                         their own posts (get_feed p_scope 'following'), and "People to follow" suggestions
                         (public.follows, set_follow, get_follow_suggestions; profiles show followers/following).
                         Posts can be liked (heart or double tap; public.post_likes, set_post_like, get_post_likers).
                         Posts can be reposted into your followers' timelines (public.post_reposts,
                         set_post_repost; "<name> reposted" above the post) and sent as a link through the system
                         share sheet (WhatsApp, Messages, ...); there are no in-app direct messages
  post/[key].tsx         One feed post on its own page, where shared links land (get_feed_post; key
                         "<author>_<place or retreat>_<YYYY-MM-DD>", src/lib/posts.ts); link preview in seo.ts.
                         Comments for signed-in members (public.post_comments, add_post_comment,
                         get_post_comments): each starts pending, netlify/functions/moderate-comment.mts
                         (pg_net + Vault secrets comment_moderator_url/_secret, Claude Haiku via the AI
                         Gateway, src/lib/commentFilter.ts precheck) publishes only clear 'ok' verdicts; the
                         rest waits in /admin/comments. The model never removes anything. Comments can be
                         reported (content_reports target 'comment') and deleted by their writer or the post author
  activity.tsx           Activity, Instagram style: likes on your posts and photos and new followers, grouped
                         by post (get_activity). The heart in the header shows a red dot and a "♥ 4 👤 1" bubble
                         for what is new since you last opened it (get_activity_counts, mark_activity_seen)
  welcome.tsx            Onboarding after sign-up: name, home city, rate 3 places
  waitlist/              join, confirm, leave
  auth/sign-in.tsx       Email OTP sign-in / sign-up
  account/               Level + points, favorites, reviews; account/profile edits the public profile, account/trips the travels
                         (photo, bio, relationship status, social links, travels)
  u/[id].tsx             Public profile, Instagram style: stats, bio, links, collection highlights and tabs for
                         photos (likeable, set_photo_like), travels (public.trips, signed-in visitors only),
                         collections (shareable links), places and reviews
  trip/[id].tsx          One trip (get_trip, signed-in visitors only): dates, note, photo grid; the owner adds
                         photos, edits or deletes the trip right there
  suggest.tsx            Suggest a place (signed in)
  admin/                 Admin area (guarded by is_admin()): cities + crawl status, places, reviews,
                         speed tests, suggestions, reports, waiting lists, venue owners
  owner/                 Venue owners: accept an invite link, edit their own listing and photos
                         (owner_update_place only allows venue fields; every change is logged)
src/
  components/            UI primitives, city ranking, place sections, speed test, sign-up gates, map,
                         mobile tab bar (BottomNav: Map, Cities, Feed, Saved, Profile)
  lib/                   theme, strings (all copy), supabase client, queries, auth, funnel, speedtest
  hooks/                 useQuery, usePaged, useBreakpoint, useUserLocation
scripts/
  import-cities.mjs      GeoNames ≥500k + nomad hotspots + Wikimedia cover photos → cities + crawl queue
  import-city-aliases.mjs GeoNames alternate names (every language, old spellings) → city_names, so the search finds "Cologne" or "Prag"
  import-colivings.mjs   scripts/data/colivings.json → idempotent SQL upsert (nearest city within 40 km)
  import-founder-hubs.mjs      scripts/data/founder-hubs.json → idempotent SQL upsert of startup campuses / founder communities (coworking, access "members")
  import-coworkings.mjs        scripts/data/coworkings-*.json → idempotent SQL upsert of hand-checked coworkings per city (Berlin, Hamburg, Frankfurt, Aarhus)
  import-work-cafes.mjs        scripts/data/cafes-*.json → idempotent SQL upsert of hand-checked work cafés per city (Frankfurt, Aarhus): enriches and locks OSM pins, adds the missing ones
  import-db-lounges.mjs        scripts/data/db-lounges.json → idempotent SQL upsert of every Deutsche Bahn DB Lounge (coworking, access "members")
  import-transit-workspaces.mjs scripts/data/transit-workspaces.json → idempotent SQL upsert of railway lounges outside Germany, coworkings in stations and work spaces at airports
  import-saarpfalz.mjs         scripts/data/saarpfalz.json → SQL in two steps: Saarpfalz towns + wider all-café crawls, then hand-checked places
  import-valais.mjs            scripts/data/valais.json → SQL in two steps: Verbier / Entremont villages + crawls and discovery tiles, then hand-checked places
  import-sri-lanka.mjs         scripts/data/cities.lk.generated.json → SQL in two steps: every Sri Lankan GeoNames town + nomad hotspots with all-café crawls and discovery tiles, then hand-checked places (scripts/data/sri-lanka.json)
  import-reims.mjs             scripts/data/reims.json → SQL in two steps: Reims as a city with an all-café crawl, then hand-checked places
  import-hand-checked.mjs      one file of hand-checked places (any category) plus an archive list → SQL (scripts/data/aarhus.json: hotels with a public work area, non-cafés and duplicates to archive)
  import-horsens.mjs           scripts/data/horsens.json → SQL in two steps: Horsens as a city with an all-café crawl and discovery tiles, then hand-checked places
  replace-collage-covers.mjs   Finds collage covers of imported cities and writes SQL that swaps in single photos
  import-discoveries.mjs scripts/data/discovery/*.json (curated active spaces / hotel lobbies with evidence) → SQL for discovery_import_curated
  import-discovery-towns.mjs   Discovery candidates in "No city yet" → their GeoNames town as a new city (+ cover, hotel tile), then publishes them
supabase/
  migrations/            Schema, RLS, RPCs, crawler schedule (applied to the project)
  functions/             crawl-city, enrich-places, lookup-addresses, discover-places, verify-places, import-cities, waitlist, account
                         (_shared/web.ts: polite fetching and fact extraction)
```

## Local development

```bash
npm install
cp .env.example .env      # fill in EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY
npm run web               # http://localhost:8081
npm run ios / npm run android
npm run typecheck && npm run lint
npm test                  # opening hours logic (node --test, Node 22+)
npm run test:sql          # hours parser, triggers and filters against a scratch Postgres (scripts/sql-tests, needs psql)
```

Without Supabase credentials the app still renders and shows a clear "backend not configured" notice instead of pretending to work. Maps on native need a development build (`npx expo run:ios|android` or EAS); Expo Go does not include `react-native-maps` with these settings or `react-native-purchases`.

The old seeded example places have been removed from the project; if any remain in another environment, **Admin → Cities** offers a one-click delete.

## Data and crawler

| Data | Source | License / attribution |
| --- | --- | --- |
| Cities, population, coordinates | [GeoNames](https://www.geonames.org) `cities15000` (≥ 500,000 inhabitants) + `scripts/data/nomad-hotspots.json`. Germany and France go down to 20,000 inhabitants (`--country DE` / `--country FR --min-population 20000 --dedupe-km 6`; suburbs inside a bigger city's crawl area are dropped). Switzerland has every town and village in `cities500` (`--country CH --min-population 1 --dedupe-km 1.5 --keep-suburbs --keep-namesakes`; namesakes get the canton, e.g. "Buchs SG"). Spain and Portugal, islands included (Canaries, Balearics, Ceuta, Melilla, Madeira, Azores), have every town and village in `cities500` too (`--country ES|PT --min-population 1 --dedupe-km 1.5 --keep-suburbs --keep-namesakes --merge-districts`; districts of a bigger town in the same municipality, such as Chamartín in Madrid, stay part of it; namesakes get the region, or the province or municipality when they share one). Resort and surf villages missing from GeoNames (Los Cristianos, Morro Jable, Lajares, Vilamoura, Carrapateira, Vila do Corvo, …) are hotspots. The US and Canada have every town and village in `cities500` too (`--country US` / `--country CA --min-population 1 --dedupe-km 1.5 --keep-suburbs --keep-namesakes --drop-neighbourhoods`; namesakes get the state or province, e.g. "Springfield, IL"). `--drop-neighbourhoods` reads each place's Wikidata item: neighbourhoods, New York boroughs, stations, bases and former municipalities are dropped, a GeoNames population more than three times Wikidata's is replaced by Wikidata's, and places without a Wikidata population (GeoNames gives some neighbourhood points a whole city's) are treated like suburbs with a small-town crawl radius. Montréal's arrondissements and a few city parts without a Wikidata link are excluded by id | CC BY 4.0, credited in the footer |
| City names in other languages | `public.city_names`: each city's own name and region, curated aliases from the `aliases` field of `scripts/data/nomad-hotspots.json` ("Kao Lak", "Koh Phangan", "Railay" …), exonyms of well-known cities (migration `20261211150000_country_and_city_exonyms.sql`) and GeoNames alternate names (`scripts/import-city-aliases.mjs`). `public.country_names` has every country in ten languages. Search compares `search_key` forms (accents folded, Koh → Ko, kh/th/ph → k/t/p, ae/oe/ue → a/o/u, double letters merged) and falls back to trigram and edit-distance matching for typos; `list_cities` returns the spelling it matched as `matched_name` ("Köln · Cologne") | GeoNames CC BY 4.0; country names from the Unicode CLDR |
| City cover photos | Wikimedia Commons via Wikidata (P18); infobox montages are swapped for a single photo of the city's Wikipedia article (`scripts/lib/covers.mjs`) | Per-photo license + author stored in `cities.cover_attribution` / `cover_source_url`, shown on the city page |
| Places and their tags (Wi‑Fi, outlets, hours, website…) | OpenStreetMap via [QLever](https://qlever.cs.uni-freiburg.de) SPARQL, Overpass as fallback | ODbL, "© OpenStreetMap contributors" on every page with OSM data, plus an "edit on OSM" link |
| Day pass, advertised Mbit/s, phone booths, 24/7, laptop policy | The venue's own public website (`enrich-places`) | Each fact is stored with the sentence and URL it came from and shown with its source |
| Colivings | Researched by hand from each operator's own website: `scripts/data/colivings.json` (with the pages checked in `sources`), imported with `scripts/import-colivings.mjs` | Coordinates geocoded with OSM Nominatim (ODbL); descriptions are our own words |
| Work cafés in Frankfurt | Researched by hand from each café's own pages and recent reviews: `scripts/data/cafes-frankfurt.json` (with the pages checked in `sources`), imported with `scripts/import-work-cafes.mjs`. Laptop rules set by the team are stored as `laptop_source` "team" | Coordinates from OSM or geocoded with OSM Nominatim (ODbL); descriptions are our own words |
| Founder hubs (STATION F, J floor, Founders House, The Sandbox) | Researched by hand from each hub's own pages: `scripts/data/founder-hubs.json` (with the pages checked in `sources`), imported with `scripts/import-founder-hubs.mjs`. Listed as coworking with access "members", or "application" for hubs you can only join by applying (The Sandbox) | Coordinates geocoded with OSM Nominatim (ODbL); descriptions are our own words |
| Coworkings in Berlin, Hamburg and Frankfurt | Researched by hand from each operator's own pages: `scripts/data/coworkings-berlin.json`, `scripts/data/coworkings-hamburg.json`, `scripts/data/coworkings-frankfurt.json` (with the pages checked in `sources`; `confidence: medium` where the operator's site blocks direct reads), imported with `scripts/import-coworkings.mjs`. Entries with `existing_slug` enrich and lock an OpenStreetMap pin of the same venue; the rest are added as coworking (source admin) in the city named by `city` | Coordinates geocoded with OSM Nominatim (ODbL); descriptions are our own words |
| Coworking chains in the US and Canada (Industrious, Expansive, Serendipity Labs, iQ Offices) | Each operator's own location pages, read by `scripts/fetch-coworking-chains.mjs` (honours robots.txt, one request per 1.5 s) into `scripts/data/coworking-chains-north-america.json`, imported with `node scripts/import-flex-offices.mjs scripts/data/coworking-chains-north-america.json`. Locations already on the map (a chain-like name within 250 m, or the same street) are left alone | Coordinates from the operator's map pin; iQ Offices and streets missing on the operator's page from OSM Nominatim (ODbL) |
| WeWork worldwide (603 locations) | A WeWork location export (CSV), turned into `scripts/data/wework-worldwide.json` by `node scripts/convert-wework-csv.mjs <csv>` and imported with `node scripts/import-flex-offices.mjs scripts/data/wework-worldwide.json`. Locations already on the map were left alone; on 2026-12-11 431 were added (and the city Be'er Sheva for one of them) | Coordinates and addresses from the export; where it gives opening hours or a marketing text instead of an address, the place shows city and country |
| DB Lounges (Deutsche Bahn) | Locations, hours, access rules and amenities from [bahn.de/service/zug/db-lounge](https://www.bahn.de/service/zug/db-lounge): `scripts/data/db-lounges.json`, imported with `scripts/import-db-lounges.mjs`. Listed as coworking with access "members" (1st class Flexpreis, BahnCard 100 1st class or BahnBonus status); lounges already crawled from OSM are updated in place and their fields locked | Coordinates from OpenStreetMap (ODbL), Köln Hbf from OSM Nominatim; descriptions are our own words |
| Station lounges and airport work spaces (ÖBB, ČD, SJ, DSB, MÁV, SNCF, Eurostar, Trenitalia, Italo, Renfe, LNER, Avanti, GWR, Amtrak, VIA Rail, station coworkings, airport coworkings and work pods) | Researched by hand from each operator's own pages: `scripts/data/transit-workspaces.json` (pages checked in `sources`, what they do not confirm in `unverified`), imported with `scripts/import-transit-workspaces.mjs`. Listed as coworking with access "members" (lounges that need an eligible ticket or status), "registration" (bookable by anyone) or "open" (free work areas); places already crawled from OSM are updated in place and their fields locked. Station cities that were missing are in `scripts/data/nomad-hotspots.json` | Coordinates from OpenStreetMap (ODbL), the station or terminal when the lounge itself is not mapped; descriptions are our own words |
| Saarpfalz-Kreis (Homburg, Bexbach, Kirkel, Blieskastel, Mandelbachtal, Gersheim, St. Ingbert) | Bexbach, Kirkel, Mandelbachtal and Gersheim added as cities; all seven crawled with every named café (`crawl_all_cafes`) and a radius that covers their districts. Bakery cafés and ice cream cafés with seats (not crawled) and places missing from OSM researched by hand from venue pages, town and parish sites and listings: `scripts/data/saarpfalz.json` (pages checked in `sources`), imported with `scripts/import-saarpfalz.mjs`; crawled places found closed are listed in `archive` | Coordinates from OpenStreetMap or OSM Nominatim (ODbL); descriptions are our own words |
| Valais (Verbier, Le Châble, Orsières, Liddes, Bourg-Saint-Pierre, Martigny) | The five villages added as cities, crawled (few cafés tag Wi-Fi there, so the crawler fell back to every named café) and queued for hotel and active discovery. Coworkings, the cafés the Verbier tourist office recommends for laptop work, and libraries researched by hand from venue pages, verbier.ch listings, BiblioValais and municipal pages: `scripts/data/valais.json` (pages checked in `sources`), imported with `scripts/import-valais.mjs`. CHF prices are in `access_note`. The Entremont colivings are in `scripts/data/colivings.json` | Coordinates from OpenStreetMap, OSM Nominatim (ODbL) or the tourist office listing; descriptions are our own words |
| Sri Lanka (95 towns) | Every GeoNames town (deduplicated within 1.5 km) plus the nomad spots (Weligama, Mirissa, Ahangama, Hiriketiya, Arugam Bay, Ella, Nilaveli, Pasikudah, Kalpitiya, Kitulgala …) added with `node scripts/import-cities.mjs --dry-run --country LK --min-population 1 --dedupe-km 1.5 --keep-suburbs --keep-namesakes` and `scripts/import-sri-lanka.mjs towns`: every named café crawled (`crawl_all_cafes`), hotel, active and campus discovery queued. Four curated regions (South Coast, Hill Country, Cultural Triangle, East Coast) in `public.areas`. Coworkings and laptop cafés researched by hand in `scripts/data/sri-lanka.json` (Plan B, Wake N Flow, Nomads Coworking, Gypcey Lounge, Verse Collective, Nest by HUB9, Regus Parkland, The Executive Centre), imported with `scripts/import-sri-lanka.mjs places`; LKR/USD prices in `access_note`. Country page at `/country/sri-lanka` | OpenStreetMap (ODbL), GeoNames (CC BY 4.0), Wikimedia Commons covers |
| Reims (incl. Bezannes / Champagne-Ardenne TGV) | Added as a hotspot (below the 500k threshold) and crawled with every named café (`crawl_all_cafes`; only two of its cafés tag Wi‑Fi in OSM). Coworkings, laptop-friendly cafés, the university library and the main city libraries researched by hand from operator pages, the URCA and Bibliothèques de Reims sites and the tourist office: `scripts/data/reims.json` (pages checked in `sources`), imported with `scripts/import-reims.mjs`; places already crawled from OSM are updated in place and their fields locked | Coordinates from OpenStreetMap or OSM Nominatim (ODbL); descriptions are our own words |
| Aarhus | Crawled with every named café within 15 km (`crawl_all_cafes`) and one hotel tile. Coworkings, work cafés and hotels with a public work area researched by hand from operator pages, local guides and Third Desk: `scripts/data/coworkings-aarhus.json`, `scripts/data/cafes-aarhus.json`, `scripts/data/aarhus.json` (pages checked in `sources`; the last one also lists the canteens, club cafeterias, shops and duplicates that were archived, with the reason). Day passes converted from DKK at 7.46 DKK per euro, including 25% VAT where the operator quotes net prices | Coordinates from OpenStreetMap or OSM Nominatim (ODbL); descriptions are our own words |
| Horsens (Central Jutland, Denmark) | Added as a city (61,000 inhabitants, below the 500k threshold), crawled with every named café (`crawl_all_cafes`) and queued for hotel and active discovery. Coworkings, cafés, the new main library in Midten, the VIA campus library and the two hotels with a co-work offer for non-guests researched by hand from operator pages and local guides: `scripts/data/horsens.json` (pages checked in `sources`, open points in `unverified`), imported with `scripts/import-horsens.mjs`. DKK prices are in `access_note` | Coordinates from OpenStreetMap or OSM Nominatim (ODbL); descriptions are our own words |
| Active spaces, hotel lobbies, university libraries and study spaces | OpenStreetMap via QLever/Overpass (`discover-places`), then the venue's own website (`verify-places`); hand-checked lists in `scripts/data/discovery/` | Every claim is stored with the quote and URL it came from in `discovery_evidence`. The place page ("Why it is on Cosurfing") shows the claim in our own words with a link to the page; the quotes are only shown in the admin review queue |
| Reviews, detail ratings, speed tests | Users | Speed tests use Cloudflare's public speed endpoints. `submit_speed_test` checks GPS distance, accuracy and network type on the server; only tests confirmed on site count toward a place's medians |

**Pipeline.** `scripts/import-cities.mjs` writes the cities and queues one crawl job per city. pg_cron then runs:

- `cosurfing-crawl-city` every minute: `crawl-city` claims the next jobs by priority and upserts places. Cafés come in only when OpenStreetMap tags them with Wi‑Fi, except in cities with `cities.crawl_all_cafes` (Paris, Berlin, Hamburg, Reims, Aarhus, Horsens, every city in Switzerland, Spain, Portugal, the US and Canada, …), which import every named café. Fields an admin edited are listed in `places.locked_fields` and never overwritten.
- `cosurfing-enrich-places` every 2 minutes: `enrich-places` reads the venue websites (honours robots.txt, SSRF-guarded, size and time limits, 90-day refresh).
- `cosurfing-lookup-addresses` every 5 minutes: `lookup-addresses` gives places whose OSM element has no address one from OSM around the pin (the element's current tags, the addressed building the pin lies in or an address point within 10 m, else the nearest house number within 25 m, shown as "Near …"); `places.address_source` says which. Overpass first, QLever when Overpass refuses Supabase's IPs; places without a result are retried after 60 days. `scripts/backfill-addresses.ts` runs the same lookup in bulk.
- `cosurfing-enqueue-due` daily: re-queues cities older than 30 days and prunes old jobs.

Visiting a city that has not been crawled yet bumps its job to the front (`request_city_crawl`). Admins can re-crawl a city or re-read its websites in **Admin → Cities**.

**About texts.** The website descriptions of venues are not shown as they are. When someone opens a place, `get_place_about` has `netlify/functions/write-place-about.mts` (Claude Haiku via the AI Gateway) write a neutral third-person text in German and English once per source text, stored in `public.place_abouts` (at most 500 per hour, same Vault secrets as the menu reader). The app shows German to browsers and devices set to German and English to everyone else, unless another language is chosen under Account (`src/lib/language.ts`, `src/hooks/useContentLanguage.ts`; kept on the device).

**Background checks of new places.** Every place a member or an admin adds (`places.source` `user` or `admin`) is queued in `public.place_checks` and checked ten minutes later, after `research-places` and `enrich-places` had their turn. `cosurfing-place-checks` (pg_cron, every 2 minutes) has `kick_place_checks()` call `netlify/functions/check-places.mts` (background function; same Vault secrets as the about texts, at most 40 checks per hour so bulk imports are spread out). It reads the OpenStreetMap objects around the pin from QLever and asks Gemini through the AI Gateway, with the Google Search, Google Maps and URL context tools, what the venue's website, Google Maps, OSM and other web pages say about name, address, website, phone, opening hours, Wi‑Fi, outdoor seating, wheelchair access, the pin and whether it has closed. A source only counts when the tools really returned it (Google Maps and web results, the website read) or the matched OSM object has the value in its tags. `src/lib/placeCheck.ts` then decides: empty fields are filled when a source other than Google Maps backs them with high confidence, and address, website and phone are corrected only when two sources agree, one of them the website or OSM; Google Maps alone never changes a listing. Names, pins, closures and everything else wait in **Admin → Background checks**, where applied changes can be undone and any place can be checked again (also from the place editor). Locked fields and team or venue hours are never touched, and accepting or undoing locks the field. The crawler and discovery pipelines are not checked this way.

**Suggestions from screenshots.** On `/suggest`, signed-in members can add up to 3 screenshots of the place in Google Maps (or a similar app). `netlify/functions/read-place-screenshot.mts` (Claude Sonnet via the AI Gateway, checks the member's Supabase access token) reads only the facts: name, category, address, city, phone, website, weekly opening hours, price level, wheelchair access and outdoor seating, validated in `src/lib/placeScreenshot.ts`. The form fills in only fields that are still empty. The screenshots are sent for reading only and never stored, shown or logged; reviews, ratings, photos and descriptions are ignored.

**Secrets.** The edge functions are deployed with `verify_jwt = false` and instead check a shared secret stored in Supabase Vault as `crawler_secret` (plus `project_url` for pg_net). Keep a local copy only in the gitignored `.env.crawler` and run the import with `set -a && . ./.env.crawler && node scripts/import-cities.mjs`.

**Colivings.** Places to stay with a workspace for residents, so they are kept apart from the places to work: they have their own tab on the city page (only shown when the city has colivings, never preselected) and are listed under "All" too, but are left out of the city's place count, city score and median Wi‑Fi, and only appear on the map when "Show colivings" is on. Their page says that you usually need a booked stay to work there and that some colivings are not open all year round. `season`, `non_guest_work` and `min_stay` hold what the operator's website says, `unknown` otherwise.

**Active spaces and hotel lobbies.** Places to work that are not workplaces: `active` (climbing and bouldering gyms, sports venues with a coworking area or laptop-friendly café) and `hotel` (hotels and hostels whose lobby welcomes laptops). Unlike colivings they count towards the city's place count and score. Both say in `non_guest_work` / `non_guest_note` whether you can work there without a session, ticket, membership or stay; they have their own city tab and ranking pages (`/paris/active-spaces`, `/rankings/hotel-lobbies`), shown only where such places exist.

They come from the **discovery pipeline**, which only publishes what a venue's own pages say:

1. `seed_discovery_tiles(category, 'world' | 'cities')` queues map tiles (10° worldwide, or one tile around each Cosurfing city). **Admin → Discovery** has the same buttons.
2. `cosurfing-discover-places` (every minute, only while tiles are queued): `discover-places` asks QLever for climbing/bouldering gyms and sports centres, or hotels and hostels with a website, in one tile (Overpass as fallback). Busy tiles are split in four, down to depth 8. Candidates are upserted by OSM id and deduplicated by name + 150 m; nothing is published at this step. Cost: one free OSM query per tile.
3. `cosurfing-verify-places` (ten parallel calls a minute, only while candidates are due; each call reads at most 12 sites and the first 300 KB of each page to stay within the edge CPU budget): `verify-places` reads each candidate's homepage plus up to two relevant subpages (coworking / FAQ / pricing), honouring robots.txt, with SSRF guards and size/time limits. Multilingual patterns (EN, FR, DE, ES, IT, PT, NL, PL, JA, KO, ZH) look for a coworking area, a lobby lounge or common room (hotels only; executive, club and guests-only lounges are ignored), laptops welcome, working without a membership, Wi‑Fi, outlets, phone booths, desks and day prices, and for penalties ("members only", "no laptops"). Each hit is saved as a quote with its URL. Pages whose content hash did not change are not re-scored.
4. `discovery_assess` turns the evidence into a score and a confidence. A candidate is published when it has a Cosurfing city within `max_city_km` and either
   - a work signal from the venue's own site plus amenities and no penalty (high confidence), or
   - **public climbing gym rule**: a climbing or bouldering gym with a working website that passes `discovery_public_gym` (no school, municipal, club or federation walls, sports halls, kids' play gyms, standalone towers or private/members-only access), or
   - **listed indoor gym rule** (no website to read): `discovery_publish_listed_gyms()` (run nightly by `cosurfing-discovery-listed-gyms`) publishes climbing gyms whose OSM name or tags clearly describe an indoor hall (`discovery_listed_gym`; crags, towers, club walls and generic names like "Rocódromo" stay out). Their page says the details are not confirmed, or
   - **hotel lobby rule**: a hotel or hostel whose own site mentions a lobby lounge, common room, coworking or laptops plus Wi‑Fi, with no penalty, or a brand known for work-friendly lobbies (`discovery_lobby_brand`: citizenM, Hoxton, Mama Shelter, Moxy, Generator, Selina, Zoku, Motel One, …).

   `discovery_settings.auto_publish` is on, so these go live directly; turn it off to review them in **Admin → Discovery** first. Weak candidates stay `insufficient` and are re-read when their `next_verify_at` comes up. `cosurfing-discovery-due` (nightly) re-scans tiles older than 60 days and retries `no_city` candidates once a city exists near them.
5. Admin edits (`locked_fields`) are never overwritten; places already listed as a café or coworking are linked as `duplicate`, not copied.

**University libraries and campus study spaces.** The same pipeline runs a third discovery category, `campus`, whose results are published as `library` places with `places.subtype` = `academic_library` or `study_space` (labelled "University library" / "Study space" in the app, with a note on whether visitors get in).

- `discover-places` finds them per tile with two QLever queries side by side: libraries tagged or named as academic (`operator:type`, `library=academic|university|research|college`, names like "Universitätsbibliothek", "大学図書館") plus tagged study rooms; and, as an optional bonus, any library that lies inside a university or college area (`spatialSearch` geometry join; if it is slow the tile still finishes with the first query).
- `verify-places` reads the library website and its visitor, study-space and opening-hours pages for campus-only signals in 11 languages: `public_access` (open to visitors / the public), `visitor_registration` (guest or day card), `study_space`, `students_only`, plus Wi‑Fi (incl. eduroam), outlets and seating.
- Rule: a campus candidate is published when its website was read (or it was hand-curated) and it does not say students only, unless it also names visitor access. `access` becomes `open`, `registration` or `members` with an English `access_note`. Students-only libraries are held as `insufficient`, and a crawler library already listed is downgraded to `members`. Existing library places are adopted (subtype, access, website) instead of duplicated.
- Libraries without a readable website are published by `discovery_publish_listed_campus(300)` every 20 minutes (`cosurfing-discovery-listed-campus`) when OSM access is not restricted, the name is specific and the operator is not a public library system or a city (`discovery_listed_campus`, `discovery_campus_name_ok`, `discovery_campus_operator_ok`); they get confidence `low`. Public, city and school libraries, annexes and archives are never labelled as campus places.
- Seed with `seed_discovery_tiles('campus', 'world')` or **Admin → Discovery → Campus**.

Hand-checked venues (like the Climbing District gyms in Paris) live in `scripts/data/discovery/*.json` with the quotes and URLs that back each fact and an `unverified` list for what the sources do not confirm. `node scripts/import-discoveries.mjs [files…] [--hold]` prints the SQL; run it in the Supabase SQL editor (or with the MCP) to publish them.

**Opening hours and laptop hours.** `places.opening_hours` keeps the text as listed (OSM, website, admin). `places.hours` is the structured week: per day a list of `[start, end]` in minutes after midnight, an end after 1440 for times past midnight, `[]` for closed, `null` when not known. A trigger derives it with `parse_opening_hours()`: team-entered hours (`hours_source = 'team'`) win over the member majority, which wins over the listing. Text it cannot read with confidence (notes, seasons, "sunset", overlapping or replacing rules…) is never guessed: `hours_status = 'needs_review'` with the reason in `hours_note`; the place shows the text, works as before and is left out of "Open now" until an admin converts it (**Admin → Places → Hours to review**) or keeps it as text. Holidays and single-date closures are flagged and shown next to the week. Members change the hours of a listed place only with a photo of the sign (`netlify/functions/read-hours-photo.mts` reads it; `save_place_fact(s)` ignore `opening_hours`); admins and venue owners have their own forms. Only real photos are shown (`hours_photo_reads.real_photo`), screenshots are read but never displayed. `laptop_hours` is no longer shown or asked for on place pages, but still backs the “Work here now” filter and the “no laptops” notice (all days `none`), and admins can edit it. It is separate: per weekday `all` (whenever open), `specific` with ranges, `none`, missing = unknown; `laptop_source` says whether it is the venue's policy, observed by the team or by members. Being open never implies laptops are welcome; only coworking spaces count as laptop-friendly while open without a policy. `open_ranges` / `laptop_ranges` (minutes of the week) back the "Open now" / "Work here now" filters, evaluated in the city's IANA time zone so daylight saving time is handled by Postgres.

**Work score (0–10).** Reviews 65 %, Wi‑Fi 10 % (measured speed beats advertised beats "has Wi‑Fi"), outlets and calls 10 %, completeness of the info 10 %, type of place 5 %. Places with few reviews start near the middle. Ties are ranked by review count, then name, both in the city list and in the "#N place to work in …" rank on the place page.

## Supabase

Project: `cosurfing` (eu-central-1). Migrations in `supabase/migrations` are already applied, except `20261110180000_has_reviews_filter.sql` and `20261110200000_structured_opening_hours.sql` (apply both, in this order, with `supabase db push`; the second backfills about 32,000 places in one transaction, so run it at a quiet time). All Edge Functions are deployed.

To reproduce elsewhere: `supabase link --project-ref <ref>`, `supabase db push`, add `crawler_secret` and `project_url` to Vault, run the city import, then `supabase functions deploy <name> --no-verify-jwt` for each function (they authenticate in code: public waitlist actions are rate‑limited, admin and account actions verify the user's session).

### Auth (email OTP)

1. Authentication → Providers → Email: enable, **disable "Confirm email"** is not needed; keep sign‑ups open.
2. Authentication → Email Templates → **Magic Link**: the app verifies an 8‑digit code (Authentication → Providers → Email → OTP length), so the template must contain `{{ .Token }}`, for example:
   `Your Cosurfing sign-in code is {{ .Token }}. It expires in 1 hour.`
   Set the **Subject** to `Your Cosurfing sign-in code` as well (not "link"): the email contains a code, not a link. Do the same for the **Confirm signup** template if it is enabled.
3. Authentication → URL Configuration: Site URL `https://cosurfing.app`, add `http://localhost:8081` and `cosurfing://` to redirect URLs.
4. For production, configure a custom SMTP sender (Resend works) so OTP emails are not rate limited.

### First admin

Admins are rows in `public.admin_users`; the client can never grant this. Sign in once in the app, then in the SQL editor:

```sql
insert into public.admin_users (user_id)
select id from auth.users where email = 'you@example.com';
```

### Edge Function secrets

Set in Dashboard → Edge Functions → Secrets (or `supabase secrets set`). `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically.

| Secret | Used by | Notes |
| --- | --- | --- |
| `SITE_URL` | waitlist, moderation-notices | `https://cosurfing.app`; links in emails |
| `RESEND_API_KEY` | waitlist, moderation-notices | Until set, joining a waiting list returns `email_not_configured` and nothing is stored; moderation notices stay queued |
| `RESEND_FROM` | waitlist, moderation-notices | Default `Luis from Cosurfing <luis@cosurfing.app>` |
| `RESEND_REPLY_TO` | waitlist, moderation-notices | Monitored mailbox for replies (also the DSA contact point) |
| `EMAIL_SANDBOX_TO` | waitlist, moderation-notices | **Testing safety net**: when set, every email is redirected to this address with the original recipient in the subject. Set it before any test, unset for production. |
| `RATE_LIMIT_SALT` | waitlist | Random string; IPs are only stored as salted hashes |

## Resend

1. Add and verify the domain `cosurfing.app` (DKIM + SPF + return‑path records).
2. Create an API key with sending access → `RESEND_API_KEY`.
3. Set `RESEND_REPLY_TO` to a mailbox you read.
4. Before the first test, set `EMAIL_SANDBOX_TO` to your own address, join a waiting list for a test city, confirm via the link in the redirected email and check that the ambassador email arrives exactly once. Then remove the sandbox variable.

Email flow: join → confirmation email (48 h token) → confirm → entry `verified` → ambassador email **"Help bring Cosurfing to {city}?"** from **Luis from Cosurfing** with the button **Book a chat with Luis** (https://cal.com/luisrieke/user-interview). Send status is stored per entry; failed sends are visible in **Admin → Waiting lists** and can be retried. Every ambassador email contains a one‑click leave link.

## Free account

Visitors: rankings, work scores, star averages and all hard facts. Written reviews are shown blurred and café cover photos only as previews; detail ratings and speed-test history are locked behind a **free account**. The app pushes sign-up with a gate after rank 10, a sticky banner and one interstitial from the second place viewed. After sign-up, `/welcome` asks for a name and home city, then whether to follow Luis Rieke (the founder). Members who onboarded earlier get the follow question once as a banner; the answer is stored in `user_metadata.founder_follow_asked_at`.
Free account: every written review, full photos, detail ratings, speed tests, points and levels. There is no paid tier (the Plus subscription, the leaderboard and weekly streaks were removed in `20261215120000_remove_leaderboard_streaks_plus.sql`; `is_plus()` now simply means "signed in").

Protection is server‑side: `get_place_reviews()` returns review bodies only to signed-in callers; detail ratings and `get_place_speed_tests()` need a signed-in caller. Full photos live in the **private** `place-photos` bucket (storage RLS allows approved photos of published places for everyone) with 24 px previews in the public `place-previews` bucket.

## MCP server

`supabase/functions/mcp` is a remote MCP server (Streamable HTTP, stateless) at `https://cosurfing.app/mcp`, which `netlify/edge-functions/mcp.ts` passes on to `https://<ref>.supabase.co/functions/v1/mcp`. Members find it under **Account → AI assistants**.

- Without a key: `find_workspaces`, `search_places`, `get_place`, `search_cities`, read with the anon key, so only what visitors see.
- With `Authorization: Bearer cosurfing_…`: also `list_saved_places`, `list_trips`, `save_place`, `remove_saved_place`. Keys live in `public.mcp_keys` as SHA-256 hashes; `create_mcp_key()` returns a key once.

Requests are limited per key and per IP (salted hash). Deploy with `supabase functions deploy mcp --no-verify-jwt`.

## Early Contributors coffee program

`/free-coffee` reimburses up to three coffees (€5 each) to the first 50 contributors after a manual review: participants send their proof with a personal code as a direct message to Luis on Instagram, TikTok or X and mark it as sent on the page; review and manual payout happen in **Admin → Coffee program**. Setup, the reviewing routine, retention and the pre-launch legal/tax checklist are in [docs/free-coffee.md](docs/free-coffee.md). It starts as a draft; nothing is visible until an admin sets it live.

## Maps

Web uses MapLibre with the OpenFreeMap `positron` style (no key). iOS uses Apple Maps. Android needs `GOOGLE_MAPS_ANDROID_API_KEY` (Maps SDK for Android) at build time.

MapLibre loads its worker from a separate file that Metro cannot resolve, so `scripts/copy-maplibre-assets.mjs` copies it to `public/maplibre-gl-worker.mjs`, together with `public/maplibre-gl.css` (runs on `postinstall` and before `build:web`; the copies are gitignored). The map library and its stylesheet load only when a map mounts (`src/components/map/maplibre.ts`), so they stay out of the first paint.

## Deploying

**Web (Netlify):** connect the repo; `netlify.toml` builds with `npm run build:web` and publishes `dist` with an SPA redirect. Set the `EXPO_PUBLIC_*` variables in Netlify (never server secrets).

**Apps (EAS):** `npx eas init` (fills `EAS_PROJECT_ID`), `eas build --profile production --platform all`. Bundle ids are `app.cosurfing.mobile`.

## Remaining setup (not possible without credentials)

- Resend domain + API key and `RESEND_REPLY_TO`; test with `EMAIL_SANDBOX_TO` first.
- Supabase Auth OTP template with `{{ .Token }}`, redirect URLs, custom SMTP.
- First admin row. Places come from the crawler; add photos only when you have the rights to them.
- Google Maps Android key, EAS project id, store listings.
- Coffee program: open DMs on TikTok and X, legal/tax review (docs/free-coffee.md).

## Principles baked in

- Only data that is known is shown; unknown facts render as "Unknown", never invented.
- Every crawled fact names its source (OpenStreetMap or the venue's website, with the quoted sentence).
- Account gating is enforced in the database RPCs, not only in the UI.
- Service keys and Resend secrets exist only in Edge Function secrets.
- Public forms are validated server‑side (honeypot, rate limits, token hashing).
- Integrations are never shown as working when they are not configured.

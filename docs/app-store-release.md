# App Store and Google Play release

Everything needed to get the Cosurfing app into both stores, plus how the review login, blocking and the admin statistics work. Both developer accounts belong to Spacifik UG.

| | iOS | Android |
| --- | --- | --- |
| App id | `app.cosurfing.mobile` | `app.cosurfing.mobile` |
| Console | [App Store Connect](https://appstoreconnect.apple.com) | [Play Console](https://play.google.com/console) |
| Map | Apple Maps, no key | Google Maps, needs a key |
| Build file | `.ipa` | `.aab` |

The version (`1.0.0`) is set in `app.config.ts`. EAS counts the build number up by itself.

## 1. Review login

Members sign in with a code sent by email. Store reviewers cannot read that mailbox, so `review@cosurfing.app` signs in with a password instead: the sign-in screen asks for it as soon as this address is entered. All other addresses still get a code.

The address is set in `src/lib/reviewAccount.ts`. The password is stored only in Supabase and the two store consoles. Never put it in the code, in a chat or in a commit.

### Set it up once

1. Create a long random password and save it in your password manager: `openssl rand -base64 24`
2. Supabase → project `cosurfing` → **Authentication → Users → Add user → Create new user**. Enter `review@cosurfing.app` and the password, and tick **Auto Confirm User**.
3. Once the new version is live on cosurfing.app, choose **Log in** there, enter the address, then the password.
4. Finish the welcome steps (name, for example "App Review", and a city). Otherwise the reviewer lands there first.
5. Do not make this account an admin or Local Guide.

### Enter it in the stores

**App Store Connect** → your app → the version → **App Review Information**: tick **Sign-in required**, enter the address and password, and paste this into **Notes**:

> Cosurfing helps people find cafés and coworking spaces to work from. Members normally sign in with a one-time code sent by email. For this review account, tap "Log in", enter the email address and tap "Send code"; the app then asks for the password instead of a code.
>
> User-generated content: members can report posts, comments, photos, reviews and profiles (flag icon) and block other members (on their profile and next to their comments). Blocked members are listed in the account settings: tap the points badge at the top right of the Map screen, then "Blocked members". We review reports in our admin area.
>
> Account deletion: tap the points badge at the top right of the Map screen, then "Delete account" at the bottom.

**Play Console** → **App content → App access**: choose that parts of the app are restricted, add an instruction with the same address and password, and paste the first paragraph above.

### Change the password or repair the account

- **New password:** delete the user in Supabase, create it again as above, then update both consoles. Do this whenever the password may have leaked.
- **Reviewer deleted the account:** they often test account deletion. Create the user again before the next submission.
- **Before every submission:** sign in once with the saved password.

## 2. Blocking

Both stores require reporting and blocking in apps where members post content.

- **Where:** *Block* on another member's profile and next to their comments. Unblock on the profile or under **Blocked members** in the account settings (points badge at the top right).
- **Effect for the member who blocks:** posts, comments, reviews, photos and suggestions from the blocked member disappear.
- **Effect for both:** they stop following each other, open trip invites between them are removed, and neither can follow, like, repost, comment on or invite the other.
- **What it does not do:** the blocked member is not told and can still open the other member's public profile.

Migration: `supabase/migrations/20270102131534_user_blocks.sql`. Applied to production on January 2, 2027.

## 3. Statistics for admins

**Admin → Blocks and reports** (`/admin/safety`), for 30 days, 90 days or all time:

- totals, and how many reports are open, removed or kept
- who gets blocked and reported. *Upheld* means the content was removed after the report
- who blocks and reports. Many reports with few upheld can point to misuse
- the latest 100 blocks and reports

Blocks that were lifted are deleted and no longer counted. You decide on reports in **Admin → Reports**, as before.

## 4. Google Maps key (Android only)

The website uses OpenFreeMap and the iPhone app uses Apple Maps, both without a key. The Android app shows Google Maps, and without a key its map stays empty.

1. [Google Cloud Console](https://console.cloud.google.com) → create or choose a project → connect a billing account.
2. **APIs & Services → Library → Maps SDK for Android → Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**. Under **API restrictions**, allow only *Maps SDK for Android*.
4. Store it in EAS. The command asks for the value:

   ```bash
   npx eas-cli@latest env:create --environment production --name GOOGLE_MAPS_ANDROID_API_KEY --visibility sensitive
   ```

5. After the first upload to Google Play, restrict the key under **Application restrictions → Android apps** to `app.cosurfing.mobile` with **two** SHA-1 fingerprints: the *app signing key* and the *upload key*. Both are in the Play Console under the app signing settings. If the first one is missing, the map is empty for everyone who installs from Google Play.

The key is built into the app, so changing it needs a new build.

## 5. Build, test, submit

Before the first build: the review login works, the Maps key is in EAS, and the changes are on `main`.

1. **Android build:** `npx eas-cli@latest build --platform android --profile production`
2. **iOS build:** `npx eas-cli@latest build --platform ios --profile production`. The first one asks for the Apple login and creates the certificates; choose the Spacifik UG team.
3. **Google Play:** create the app in the Play Console and upload the first `.aab` by hand under **Testing → Internal testing**. Install it on a phone through the test link.
4. **Apple:** `npx eas-cli@latest submit --platform ios --latest`, then install it on an iPhone through TestFlight.
5. **Check on both phones:** sign in, map, location, adding a photo from camera and library, comment, report, block, delete an account (not the review account).
6. Fill in the store pages: texts, screenshots, privacy details, age rating. Apple also needs iPad screenshots, because the app supports iPad. Google asks for a web link for account deletion.
7. Submit for review in both consoles.

For an update: raise `version` in `app.config.ts`, check the review login, then build and submit again.

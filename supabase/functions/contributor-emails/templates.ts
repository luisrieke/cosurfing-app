// Emails that bring contributors back. English only for now.

import { operatorFooterHtml, operatorFooterText } from '../_shared/operator.ts';

export interface Suggestion {
  slug: string;
  name: string;
  review_count: number;
}

export interface Email {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function layout(site: string, bodyHtml: string, footerHtml: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>Cosurfing</title>
  </head>
  <body style="margin:0;padding:0;background:#F4EFE6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#2A211A;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4EFE6;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFCF7;border-radius:16px;border:1px solid #E2D9C9;">
            <tr>
              <td style="padding:28px 32px 0 32px;font-size:16px;font-weight:600;">Cosurfing</td>
            </tr>
            <tr>
              <td style="padding:20px 32px 28px 32px;font-size:16px;line-height:25px;">
                ${bodyHtml}
              </td>
            </tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
            <tr>
              <td style="padding:16px 32px;font-size:12px;line-height:18px;color:#76695B;">
                ${footerHtml}${operatorFooterHtml(site)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function button(label: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0;">
  <tr>
    <td style="border-radius:12px;background:#2A211A;">
      <a href="${escapeHtml(url)}" style="display:inline-block;padding:14px 22px;font-size:16px;font-weight:600;color:#FFF9F0;text-decoration:none;border-radius:12px;">${escapeHtml(label)}</a>
    </td>
  </tr>
</table>`;
}

function p(html: string): string {
  return `<p style="margin:0 0 16px 0;">${html}</p>`;
}

function hello(name: string): string {
  return name.trim() ? `Hi ${name.trim()},` : 'Hi,';
}

function suggestionsHtml(site: string, list: Suggestion[], src: string): string {
  if (list.length === 0) return '';
  const items = list
    .map((s) => {
      const url = `${site}/place/${s.slug}/review?src=${src}`;
      const bonus = s.review_count === 0 ? ' <span style="color:#A8642A;">· no reviews yet, +5 bonus</span>' : '';
      return `<li style="margin:0 0 8px 0;"><a href="${escapeHtml(url)}" style="color:#2A211A;font-weight:600;">${escapeHtml(s.name)}</a>${bonus}</li>`;
    })
    .join('');
  return `<ul style="margin:0 0 16px 0;padding-left:20px;">${items}</ul>`;
}

function suggestionsText(site: string, list: Suggestion[], src: string): string {
  return list
    .map((s) => `- ${s.name}${s.review_count === 0 ? ' (no reviews yet, +5 bonus)' : ''}: ${site}/place/${s.slug}/review?src=${src}`)
    .join('\n');
}

const SIGN = 'Thanks,\nLuis from Cosurfing';

/** Email types a member can turn off one by one. Keep in sync with strings.emailSettings in the app. */
export const EMAIL_TYPE_LABELS = {
  all: 'all',
  new_follower: '“New followers”',
  trip_invite: '“Trip invites”',
  review_invite: '“Review requests”',
  review_live: '“Your review is live”',
  visit_prompt: '“How was it?”',
  impact_digest: '“Your monthly impact”',
} as const;

export type EmailType = keyof typeof EMAIL_TYPE_LABELS;

export interface Unsubscribe {
  url: string;
  settingsUrl: string;
}

function unsubscribeFooter(reason: string, type: Exclude<EmailType, 'all'>, unsubscribe: Unsubscribe): { html: string; text: string } {
  const label = `Unsubscribe from ${EMAIL_TYPE_LABELS[type]} emails`;
  return {
    html: `${escapeHtml(reason)} <a href="${escapeHtml(unsubscribe.url)}" style="color:#76695B;">${escapeHtml(label)}</a> · <a href="${escapeHtml(unsubscribe.settingsUrl)}" style="color:#76695B;">Email settings</a>`,
    text: `${reason}\n${label}: ${unsubscribe.url}\nEmail settings: ${unsubscribe.settingsUrl}`,
  };
}

const NUDGE_REASON = 'You get these emails because you turned on contribution emails in your Cosurfing account.';

export function reviewLiveEmail(input: {
  site: string;
  name: string;
  place: { name: string; slug: string };
  city: { name: string; slug: string } | null;
  suggestions: Suggestion[];
  unsubscribe: Unsubscribe;
}): Email {
  const { site, place, city, suggestions } = input;
  const footer = unsubscribeFooter('You get this email once when a review of yours goes live.', 'review_live', input.unsubscribe);
  const placeUrl = `${site}/place/${place.slug}`;
  const rateUrl = city ? `${site}/${city.slug}/rate?src=email_live` : null;
  const subject = `Your review of ${place.name} is live`;
  const more =
    suggestions.length > 0 && city
      ? p(`Know more places in ${escapeHtml(city.name)}? These could use your rating:`) + suggestionsHtml(site, suggestions, 'email_live')
      : '';
  const html = layout(
    site,
    p(escapeHtml(hello(input.name))) +
      p(
        `your review of <a href="${escapeHtml(placeUrl)}" style="color:#2A211A;font-weight:600;">${escapeHtml(place.name)}</a> is now live on Cosurfing. Remote workers looking for a place to work will see it from now on. Thank you!`,
      ) +
      more +
      (rateUrl ? button('Rate more places', rateUrl) : '') +
      p(`<span style="white-space:pre-line;">${escapeHtml(SIGN)}</span>`),
    footer.html,
  );
  const text = [
    hello(input.name),
    '',
    `your review of ${place.name} is now live on Cosurfing: ${placeUrl}`,
    'Remote workers looking for a place to work will see it from now on. Thank you!',
    suggestions.length > 0 && city ? `\nKnow more places in ${city.name}? These could use your rating:\n${suggestionsText(site, suggestions, 'email_live')}` : '',
    rateUrl ? `\nRate more places: ${rateUrl}` : '',
    '',
    SIGN,
    '',
    footer.text,
    operatorFooterText(site),
  ].join('\n');
  return { subject, html, text };
}

export function visitPromptEmail(input: { site: string; name: string; place: { name: string; slug: string }; unsubscribe: Unsubscribe }): Email {
  const { site, place } = input;
  const subject = `How was ${place.name}?`;
  const starUrl = (n: number) => `${site}/place/${place.slug}/review?rating=${n}&src=email_prompt`;
  const stars = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<td style="padding:0 4px;"><a href="${escapeHtml(starUrl(n))}" style="display:inline-block;padding:10px 12px;border-radius:10px;border:1px solid #E2D9C9;color:#D99A2B;font-size:22px;text-decoration:none;" aria-label="${n} stars">${'★'.repeat(n)}</a></td>`,
    )
    .join('');
  const footer = unsubscribeFooter(NUDGE_REASON, 'visit_prompt', input.unsubscribe);
  const html = layout(
    site,
    p(escapeHtml(hello(input.name))) +
      p(`you worked at or saved <strong>${escapeHtml(place.name)}</strong> recently. How good is it for working? Tap the stars, it takes 5 seconds:`) +
      `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px 0;"><tr>${stars}</tr></table>` +
      p('Add a sentence on the next page and earn 10 points.') +
      p(`<span style="white-space:pre-line;">${escapeHtml(SIGN)}</span>`),
    footer.html,
  );
  const text = [
    hello(input.name),
    '',
    `you worked at or saved ${place.name} recently. How good is it for working? Pick your rating:`,
    ...[5, 4, 3, 2, 1].map((n) => `${n} ${n === 1 ? 'star' : 'stars'}: ${starUrl(n)}`),
    '',
    'Add a sentence on the next page and earn 10 points.',
    '',
    SIGN,
    '',
    footer.text,
    operatorFooterText(site),
  ].join('\n');
  return { subject, html, text };
}

export function impactDigestEmail(input: {
  site: string;
  name: string;
  views: number;
  unlocks: number;
  reviews: number;
  city: { name: string; slug: string } | null;
  suggestions: Suggestion[];
  unsubscribe: Unsubscribe;
}): Email {
  const { site, views, unlocks, city, suggestions } = input;
  const subject =
    views > 0 ? `Places you reviewed were viewed ${views.toLocaleString('en-US')} times this month` : 'People read your reviews this month';
  const facts = [
    views > 0 ? `the places you reviewed were viewed <strong>${views.toLocaleString('en-US')} times</strong>` : null,
    unlocks > 0 ? `your reviews were opened <strong>${unlocks.toLocaleString('en-US')} ${unlocks === 1 ? 'time' : 'times'}</strong>` : null,
  ].filter(Boolean);
  const factsText = [
    views > 0 ? `the places you reviewed were viewed ${views.toLocaleString('en-US')} times` : null,
    unlocks > 0 ? `your reviews were opened ${unlocks.toLocaleString('en-US')} ${unlocks === 1 ? 'time' : 'times'}` : null,
  ].filter(Boolean);
  const rateUrl = city ? `${site}/${city.slug}/rate?src=email_live` : `${site}/`;
  const footer = unsubscribeFooter(NUDGE_REASON, 'impact_digest', input.unsubscribe);
  const html = layout(
    site,
    p(escapeHtml(hello(input.name))) +
      p(`in the last 30 days ${facts.join(' and ')}. That is how many people your ${input.reviews === 1 ? 'review helps' : `${input.reviews} reviews help`} find a good place to work.`) +
      (suggestions.length > 0 && city
        ? p(`These places in ${escapeHtml(city.name)} could use your rating next:`) + suggestionsHtml(site, suggestions, 'email_live')
        : '') +
      button('Rate more places', rateUrl) +
      p(`<span style="white-space:pre-line;">${escapeHtml(SIGN)}</span>`),
    footer.html,
  );
  const text = [
    hello(input.name),
    '',
    `in the last 30 days ${factsText.join(' and ')}. That is how many people your ${input.reviews === 1 ? 'review helps' : `${input.reviews} reviews help`} find a good place to work.`,
    suggestions.length > 0 && city ? `\nThese places in ${city.name} could use your rating next:\n${suggestionsText(site, suggestions, 'email_live')}` : '',
    `\nRate more places: ${rateUrl}`,
    '',
    SIGN,
    '',
    footer.text,
    operatorFooterText(site),
  ].join('\n');
  return { subject, html, text };
}

export interface Follower {
  id: string;
  name: string;
  avatarUrl: string | null;
  followedBack: boolean;
}

function followerNames(list: Follower[]): string {
  const [first, second] = list;
  if (list.length === 1) return first.name;
  if (list.length === 2) return `${first.name} and ${second.name}`;
  return `${first.name} and ${list.length - 1} others`;
}

export function newFollowerEmail(input: { site: string; name: string; followers: Follower[]; followersUrl: string; unsubscribe: Unsubscribe }): Email {
  const { site, followers } = input;
  const subject = `${followerNames(followers)} started following you on Cosurfing`;
  const profileUrl = (f: Follower) => `${site}/u/${f.id}?src=email_follow`;
  const initial = (f: Follower) => escapeHtml((f.name.trim()[0] ?? 'C').toUpperCase());
  const rows = followers
    .slice(0, 10)
    .map((f) => {
      const avatar = f.avatarUrl
        ? `<img src="${escapeHtml(f.avatarUrl)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:22px;object-fit:cover;" />`
        : `<div style="width:44px;height:44px;border-radius:22px;background:#E9DFCF;color:#2A211A;font-size:18px;font-weight:600;line-height:44px;text-align:center;">${initial(f)}</div>`;
      const action = f.followedBack ? 'View profile' : 'Follow back';
      return `<tr>
  <td width="56" style="padding:8px 0;vertical-align:middle;">${avatar}</td>
  <td style="padding:8px 0;vertical-align:middle;"><a href="${escapeHtml(profileUrl(f))}" style="color:#2A211A;font-weight:600;text-decoration:none;">${escapeHtml(f.name)}</a></td>
  <td align="right" style="padding:8px 0;vertical-align:middle;"><a href="${escapeHtml(profileUrl(f))}" style="display:inline-block;padding:8px 14px;border-radius:10px;background:${f.followedBack ? '#FFFCF7' : '#2A211A'};border:1px solid #2A211A;color:${f.followedBack ? '#2A211A' : '#FFF9F0'};font-size:14px;font-weight:600;text-decoration:none;">${action}</a></td>
</tr>`;
    })
    .join('');
  const more = followers.length > 10 ? p(`and ${followers.length - 10} more.`) : '';
  const intro =
    followers.length === 1
      ? `<strong>${escapeHtml(followers[0].name)}</strong> started following you on Cosurfing. They will see the places you discover in their timeline.`
      : `${followers.length} people started following you on Cosurfing. They will see the places you discover in their timeline.`;
  const footer = unsubscribeFooter('You get this email when someone follows you on Cosurfing.', 'new_follower', input.unsubscribe);
  const html = layout(
    site,
    p(escapeHtml(hello(input.name))) +
      p(intro) +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px 0;">${rows}</table>` +
      more +
      button('See your followers', input.followersUrl) +
      p(`<span style="white-space:pre-line;">${escapeHtml(SIGN)}</span>`),
    footer.html,
  );
  const text = [
    hello(input.name),
    '',
    followers.length === 1
      ? `${followers[0].name} started following you on Cosurfing. They will see the places you discover in their timeline.`
      : `${followers.length} people started following you on Cosurfing. They will see the places you discover in their timeline.`,
    '',
    ...followers.map((f) => `- ${f.name} (${f.followedBack ? 'view profile' : 'follow back'}): ${profileUrl(f)}`),
    '',
    SIGN,
    '',
    footer.text,
    operatorFooterText(site),
  ].join('\n');
  return { subject, html, text };
}

export interface TripInviteTrip {
  /** "Horsens, Denmark" */
  place: string;
  startsOn: string;
  endsOn: string | null;
  note: string | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function tripDay(iso: string, withYear: boolean): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

/** "30 Dec 2026 – 4 Jan 2027", "2 – 9 May 2027" style, from ISO dates. */
export function tripDates(startsOn: string, endsOn: string | null): string {
  if (!endsOn) return `from ${tripDay(startsOn, true)}`;
  if (endsOn === startsOn) return tripDay(startsOn, true);
  const sameYear = startsOn.slice(0, 4) === endsOn.slice(0, 4);
  return `${tripDay(startsOn, !sameYear)} – ${tripDay(endsOn, true)}`;
}

/**
 * "<inviter> invited you on their trip to <place>". Members get it when they are invited by name
 * (the button opens the trip page to join or decline); people invited by address get a personal
 * join link that also works before they have an account.
 */
export function tripInviteEmail(input: {
  site: string;
  /** Recipient's name; empty for invites to an address. */
  name: string;
  inviterName: string;
  inviterAvatarUrl: string | null;
  trip: TripInviteTrip;
  url: string;
  /** Members can turn these emails off; people without an account only got this one. */
  unsubscribe: Unsubscribe | null;
}): Email {
  const { site, trip, inviterName } = input;
  const dates = tripDates(trip.startsOn, trip.endsOn);
  const subject = `${inviterName} invited you on a trip to ${trip.place}`;
  const avatar = input.inviterAvatarUrl
    ? `<img src="${escapeHtml(input.inviterAvatarUrl)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:22px;object-fit:cover;" />`
    : `<div style="width:44px;height:44px;border-radius:22px;background:#E9DFCF;color:#2A211A;font-size:18px;font-weight:600;line-height:44px;text-align:center;">${escapeHtml((inviterName.trim()[0] ?? 'C').toUpperCase())}</div>`;
  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 8px 0;"><tr><td style="padding:16px 20px;background:#FBF1DC;border-radius:12px;border:1px solid #EED9AE;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td width="56" style="vertical-align:middle;">${avatar}</td>
      <td style="vertical-align:middle;">
        <p style="margin:0;font-size:18px;font-weight:600;">${escapeHtml(trip.place)}</p>
        <p style="margin:0;color:#76695B;">${escapeHtml(dates)}</p>
      </td>
    </tr></table>
    ${trip.note ? `<p style="margin:12px 0 0 0;">${escapeHtml(trip.note)}</p>` : ''}
  </td></tr></table>`;
  const intro = `<strong>${escapeHtml(inviterName)}</strong> invited you on their trip to <strong>${escapeHtml(trip.place)}</strong> on Cosurfing.`;
  const what = input.unsubscribe
    ? 'Join it to have the trip on your profile too and add your photos. You are only on the trip once you join.'
    : 'Join it to have the trip on your profile and share photos with everyone on it. Creating an account is free and takes a minute.';
  const footer = input.unsubscribe
    ? unsubscribeFooter('You get this email when someone invites you on a trip.', 'trip_invite', input.unsubscribe)
    : {
        html: escapeHtml(`${inviterName} invited this address on Cosurfing. If you do not know them, you can ignore this email.`),
        text: `${inviterName} invited this address on Cosurfing. If you do not know them, you can ignore this email.`,
      };
  const html = layout(
    site,
    p(escapeHtml(hello(input.name))) +
      p(intro) +
      card +
      p(escapeHtml(what)) +
      button('Join the trip', input.url) +
      p(`<span style="white-space:pre-line;">${escapeHtml(SIGN)}</span>`),
    footer.html,
  );
  const text = [
    hello(input.name),
    '',
    `${inviterName} invited you on their trip to ${trip.place} on Cosurfing.`,
    '',
    `${trip.place} · ${dates}`,
    trip.note ? trip.note : '',
    '',
    what,
    `Join the trip: ${input.url}`,
    '',
    SIGN,
    '',
    footer.text,
    operatorFooterText(site),
  ].join('\n');
  return { subject, html, text };
}

function inviterAvatar(name: string, url: string | null): string {
  return url
    ? `<img src="${escapeHtml(url)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:22px;object-fit:cover;" />`
    : `<div style="width:44px;height:44px;border-radius:22px;background:#E9DFCF;color:#2A211A;font-size:18px;font-weight:600;line-height:44px;text-align:center;">${escapeHtml((name.trim()[0] ?? 'C').toUpperCase())}</div>`;
}

/**
 * "<inviter> asked you to review <place>": a member who reviewed a place picked the recipient on
 * Cosurfing. The stars and the button open the review form of that place.
 */
export function reviewInviteEmail(input: {
  site: string;
  name: string;
  inviterName: string;
  inviterAvatarUrl: string | null;
  /** The inviter's own stars, when their review is live. */
  inviterRating: number | null;
  place: { name: string; slug: string; city: string | null };
  unsubscribe: Unsubscribe;
}): Email {
  const { site, place, inviterName } = input;
  const subject = `${inviterName} asked you to review ${place.name}`;
  const reviewUrl = `${site}/place/${place.slug}/review?src=invite`;
  const starUrl = (n: number) => `${site}/place/${place.slug}/review?rating=${n}&src=invite`;
  const stars = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<td style="padding:0 4px;"><a href="${escapeHtml(starUrl(n))}" style="display:inline-block;padding:10px 12px;border-radius:10px;border:1px solid #E2D9C9;color:#D99A2B;font-size:22px;text-decoration:none;" aria-label="${n} stars">${'★'.repeat(n)}</a></td>`,
    )
    .join('');
  const where = place.city ? `${place.name}, ${place.city}` : place.name;
  const rated = input.inviterRating ? `${inviterName} gave it ${'★'.repeat(input.inviterRating)}` : `${inviterName} reviewed it`;
  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px 0;"><tr><td style="padding:16px 20px;background:#FBF1DC;border-radius:12px;border:1px solid #EED9AE;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td width="56" style="vertical-align:middle;">${inviterAvatar(inviterName, input.inviterAvatarUrl)}</td>
      <td style="vertical-align:middle;">
        <p style="margin:0;font-size:18px;font-weight:600;">${escapeHtml(where)}</p>
        <p style="margin:0;color:#76695B;">${escapeHtml(rated)}</p>
      </td>
    </tr></table>
  </td></tr></table>`;
  const ask = 'Worked there too? Add your review so the next remote workers know what to expect. It takes a minute.';
  const footer = unsubscribeFooter('You get this email when a member you may know asks you to review a place.', 'review_invite', input.unsubscribe);
  const html = layout(
    site,
    p(escapeHtml(hello(input.name))) +
      p(`<strong>${escapeHtml(inviterName)}</strong> reviewed <strong>${escapeHtml(place.name)}</strong> on Cosurfing and asked you to review it too.`) +
      card +
      p(escapeHtml(ask)) +
      `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 4px 0;"><tr>${stars}</tr></table>` +
      button('Write your review', reviewUrl) +
      p(`<span style="white-space:pre-line;">${escapeHtml(SIGN)}</span>`),
    footer.html,
  );
  const text = [
    hello(input.name),
    '',
    `${inviterName} reviewed ${place.name} on Cosurfing and asked you to review it too.`,
    '',
    `${where} · ${rated}`,
    '',
    ask,
    `Write your review: ${reviewUrl}`,
    '',
    SIGN,
    '',
    footer.text,
    operatorFooterText(site),
  ].join('\n');
  return { subject, html, text };
}

const GUIDE_SIGN = 'With a lot of gratitude,\nLuis from Cosurfing';

export function guideWelcomeEmail(input: { site: string; name: string; message: string; city: { name: string; slug: string } | null; profileUrl: string }): Email {
  const { site, city } = input;
  const first = input.name.trim();
  const subject = first ? `Thank you, ${first}: you are now a Cosurfing Local Guide` : 'Thank you: you are now a Cosurfing Local Guide';
  const url = city ? `${site}/${city.slug}/rate?src=email_live` : `${site}/`;
  const why =
    'Local Guide is not something anyone can sign up for. I only give it to a small group of people I trust a lot, or who have shown again and again that their reviews are of great quality. You are one of them.';
  const perks = [
    'Your reviews, photos, place suggestions and edits now go live right away, without waiting for my review.',
    'Anything you still had waiting is already live.',
    'Your profile and reviews carry the Local Guide badge, so other remote workers know they can rely on you.',
  ];
  const ask = 'All I ask is that you keep doing what you already do so well: stay honest, and only share photos you took yourself, without recognizable people.';
  const html = layout(
    site,
    p(escapeHtml(hello(input.name))) +
      p(`<span style="white-space:pre-line;">${escapeHtml(input.message)}</span>`) +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px 0;"><tr><td style="padding:16px 20px;background:#FBF1DC;border-radius:12px;border:1px solid #EED9AE;">
        <p style="margin:0 0 8px 0;font-weight:600;">Why you</p>
        <p style="margin:0;">${escapeHtml(why)}</p>
      </td></tr></table>` +
      p('<strong>What changes for you</strong>') +
      `<ul style="margin:0 0 16px 0;padding-left:20px;">${perks.map((x) => `<li style="margin:0 0 8px 0;">${escapeHtml(x)}</li>`).join('')}</ul>` +
      p(escapeHtml(ask)) +
      button(city ? `Add places in ${city.name}` : 'Open Cosurfing', url) +
      p(`You can see your badge on <a href="${escapeHtml(input.profileUrl)}" style="color:#2A211A;font-weight:600;">your profile</a>. And if you ever have ideas or feedback, just reply to this email, I read every one.`) +
      p(`<span style="white-space:pre-line;">${escapeHtml(GUIDE_SIGN)}</span>`),
    'You get this email once because you were made a Local Guide on Cosurfing.',
  );
  const text = [
    hello(input.name),
    '',
    input.message,
    '',
    'Why you',
    why,
    '',
    'What changes for you',
    ...perks.map((x) => `- ${x}`),
    '',
    ask,
    '',
    `${city ? `Add places in ${city.name}` : 'Open Cosurfing'}: ${url}`,
    `Your profile: ${input.profileUrl}`,
    '',
    'If you ever have ideas or feedback, just reply to this email, I read every one.',
    '',
    GUIDE_SIGN,
    operatorFooterText(site),
  ].join('\n');
  return { subject, html, text };
}

/** type null: the old link that turns off all contribution emails. */
export function unsubscribedPage(site: string, ok: boolean, type: Exclude<EmailType, 'all'> | null): string {
  const what = type ? `${EMAIL_TYPE_LABELS[type]} emails` : 'contribution emails';
  const message = ok
    ? `Done. You will not get ${what} anymore. Other emails stay as they are, you can change every type in your email settings.`
    : 'This link is not valid anymore. You can turn emails off one by one in your email settings.';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Cosurfing</title></head>
<body style="margin:0;padding:48px 16px;background:#F4EFE6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#2A211A;">
<div style="max-width:480px;margin:0 auto;background:#FFFCF7;border:1px solid #E2D9C9;border-radius:16px;padding:28px 32px;font-size:16px;line-height:25px;">
<p style="margin:0 0 16px 0;font-weight:600;">Cosurfing</p><p style="margin:0 0 16px 0;">${escapeHtml(message)}</p>
<a href="${escapeHtml(`${site}/account/emails`)}" style="color:#2A211A;font-weight:600;">Open email settings</a></div></body></html>`;
}

import { LegalPage, type LegalClause } from '@/components/LegalPage';
import { OPERATOR, OPERATOR_ADDRESS } from '@/lib/legal';
import { PRIVACY_UPDATED } from '@/lib/terms';

const SUMMARY = [
  'No analytics, no advertising trackers, no tracking cookies.',
  'Your account needs only an email address. Your display name, avatar and contributions are public.',
  'Your data is stored in the EU (Frankfurt). Some service providers are based in the USA.',
  'You can delete your account in the app at any time.',
];

const CLAUSES: LegalClause[] = [
  {
    title: '1. Controller',
    paragraphs: [
      `${OPERATOR.company}, ${OPERATOR_ADDRESS}, represented by its managing director ${OPERATOR.director}. Email: ${OPERATOR.email}.`,
      'We have not appointed a data protection officer because we are not required to.',
    ],
  },
  {
    title: '2. Visiting cosurfing.app and using the apps',
    paragraphs: [
      'When you open Cosurfing, your device sends technical data to our hosting provider: IP address, date and time, the page requested, browser or app version and operating system. This is needed to deliver the website and the app and to keep them secure (Art. 6 (1) (f) GDPR). Logs are kept by our providers for a short time only.',
      'Website hosting: Netlify, Inc., 101 2nd Street, San Francisco, CA 94105, USA. Database, sign-in, file storage and server functions: Supabase, Inc., USA, with our data stored in Frankfurt, Germany (AWS eu-central-1).',
      'Cosurfing uses no analytics, no advertising networks and no tracking cookies.',
    ],
  },
  {
    title: '3. Storage on your device',
    paragraphs: [
      'We store a few entries in your browser’s local storage or in the app’s storage: your sign-in session, place drafts and speed tests you have not sent yet, and on this device only a counter of place pages viewed without an account, when you closed a sign-up hint, and the language you chose for place descriptions. These entries never leave your device except the sign-in session, which is sent to Supabase to prove you are signed in. They are necessary to provide the service you requested (§ 25 (2) no. 2 TDDDG). You can delete them at any time in your browser settings or by signing out.',
    ],
  },
  {
    title: '4. Maps, city search, images and speed tests',
    paragraphs: [
      'To show these features, your browser or app connects directly to the following services, which receive your IP address and the request. Legal basis: Art. 6 (1) (f) GDPR; our legitimate interest is a working map, search and speed test.',
      'Map tiles on the web: OpenFreeMap (tiles.openfreemap.org). Map in the iOS and Android apps: Apple Maps (Apple Inc., USA) or Google Maps (Google Ireland Ltd., Ireland). City search: Photon by komoot GmbH, Germany (photon.komoot.io). City photos come from Wikimedia Commons and are delivered through our own hosting.',
      'Speed tests: your device downloads and uploads test data from Cloudflare, Inc., USA (speed.cloudflare.com). Cloudflare sees your IP address.',
      'The “Directions” button opens Google Maps or Apple Maps. Only then do those services receive data, under their own privacy policies.',
    ],
  },
  {
    title: '5. Your account',
    paragraphs: [
      'To create an account we need your email address. We send you a one-time code to sign in. We store the date and the version of the Terms of Use you accepted. Legal basis: Art. 6 (1) (b) GDPR (contract).',
      'During onboarding you can add a display name, a profile picture and your home cities. Your display name, profile picture, level, points and your published places, reviews, photos and collections are shown on your public profile and next to your contributions. Collections are public lists of places: anyone with the link can see them with your display name, and search engines can list them. The places you save to your Saved list stay private. Travels you add to your profile (destination, dates, note, places, organizers and trip photos) are only shown to signed-in members, never to visitors without an account or to search engines. Your email address is never shown to other users.',
      'Sign-in and account emails are sent through Supabase.',
      'Under Account → AI assistants you can create personal keys that let an AI app of your choice read your saved places and trips and save or remove places for you. We store the key’s name, its last four characters, a hash of the key, and when it was created and last used. The app you connect receives this data at your request and processes it under its own privacy policy. You can delete a key at any time. Legal basis: Art. 6 (1) (b) GDPR.',
    ],
  },
  {
    title: '6. Your contributions',
    paragraphs: [
      'Reviews, ratings, photos, comments, menus, offers, Wi‑Fi tips, facts, place suggestions and reports are stored with your user ID. Published contributions are public. Photos are re-encoded on upload, which removes location and camera data (EXIF). Legal basis: Art. 6 (1) (b) GDPR.',
      'Comments on feed posts are stored with your user ID and shown to signed-in members. Before a comment goes live, its text (without your name or user ID) is checked for spam, insults and personal data by an AI model from Anthropic PBC, USA (Claude), which we reach through Netlify’s AI Gateway (Netlify, Inc., USA). Anthropic does not use this text to train its models. The model only decides whether a comment is published right away or checked by a person first; it never removes content. Legal basis: Art. 6 (1) (f) GDPR; our legitimate interest is keeping the community free of spam and abuse. You can delete your comments at any time; the author of a post can delete comments under it.',
      'If you block another member, we store that you blocked them and when, so we can hide their content from you and stop them from following you or commenting on your posts. They are not told. Our admins can see blocks and reports to spot abuse (Art. 6 (1) (f) GDPR). A block is deleted when you lift it or when one of the two accounts is deleted.',
      'Reports about content are stored with the reporter’s user ID and the user ID of the content’s author, or the email address of reporters without an account, so we can handle them and send the confirmation and our decision (Art. 16 and 17 Digital Services Act, Art. 6 (1) (c) GDPR). Email addresses of reporters without an account are removed 180 days after the decision. When we remove or restrict content, we email the author our reasons; we keep a record of these emails for one year.',
      'When a review of yours goes live, we email you once with a link to it and a few places nearby that have few reviews (Art. 6 (1) (b) GDPR). If you turn on contribution emails during onboarding or under Account → Emails, we also email you about places you saved or tested a speed test at (about a day later, at most one every 3 days, only if you have not reviewed the place yet) and once a month about how often the places you reviewed were viewed. Legal basis: your consent (Art. 6 (1) (a) GDPR), which you can withdraw at any time in your account or with the link in every email. Emails are sent through Resend (Plus Five Thirty, Inc., USA). We keep a record of each email (type, place, time sent) for 400 days.',
      'To show reviewers how many people their reviews reach, we count how often each place page is opened per day. The count is a single number per place and day, without any user ID, IP address or device data; your device only remembers which places it already counted today. We delete these counts after two years.',
    ],
  },
  {
    title: '7. Speed tests and location',
    paragraphs: [
      '“Near me” on the map uses your device location only on your device. It is not sent to us.',
      'When you send a speed test, we check once that you are at the place. For this we store your location rounded to about 11 metres, its accuracy, your network type and a salted hash of your IP address. Only our admins can see this data. We use it to verify the test and prevent manipulation (Art. 6 (1) (f) GDPR) and remove it after 30 days. The speed result itself stays with the place.',
    ],
  },
  {
    title: '8. City waiting list',
    paragraphs: [
      'If you join a city’s waiting list we store your email address, optional first name and a salted hash of your IP address, and send you a confirmation email (double opt-in). Only after you confirm do we send you one email about Cosurfing in that city and a possible user interview. Emails are sent through Resend (Plus Five Thirty, Inc., USA). Legal basis: your consent (Art. 6 (1) (a) GDPR), which you can withdraw at any time with the link in every email.',
      'Unconfirmed entries are deleted after 30 days. If you leave the list, your entry is deleted after 30 days. The IP hash is removed after 30 days.',
    ],
  },
  {
    title: '9. Forms for venues and contact requests',
    paragraphs: [
      'Venue owners register through a form by Tally BV, Belgium. It receives the place you came from and, if you are signed in, your email address and user ID. We use your answers to verify that you run the place and to set up passes, offers and opening hours with you (Art. 6 (1) (b) GDPR).',
      'You can contact a place, host or pop-up through the “Send a request” form by Tally BV, Belgium, on its page. It receives the place, host or pop-up, your email address and user ID if you are signed in, and the name, date and message you enter. Your request reaches the Cosurfing team first; we pass it on to the venue or host and send you their answer by email (Art. 6 (1) (b) GDPR). The phone numbers, email addresses and social accounts behind “Show direct contact details” are business contact details from OpenStreetMap and the venues’ and hosts’ own websites.',
    ],
  },
  {
    title: '9a. Early Contributors coffee program',
    paragraphs: [
      'If you join the program at cosurfing.app/free-coffee, we store that you joined, when, which version of the program terms you accepted, your spot and the status of each step. Legal basis: performance of the program terms you accepted (Art. 6 (1) (b) GDPR).',
      'When you join, you get a personal code. You send your proof as a direct message to Luis Rieke, founder of Cosurfing, on Instagram, TikTok or X, and then tell us on cosurfing.app/free-coffee which steps you sent and the username you sent it from. We store that username and the platform with your participation so we can match the message to your account. What the message contains: your code, screenshots of your review, photos and place suggestion, a screenshot of your location at the place, a photo of your receipt and, for Step 3, a friend’s account email or a post link and screenshot.',
      'We do not copy the screenshots or the receipt into Cosurfing’s systems. A location screenshot and a receipt show where you were and what you bought; Luis uses them only to check your visit. To prevent a receipt from being reimbursed twice, we store the receipt details (venue, date, total, receipt number) when a step is approved. Please cover card numbers and anything else you do not want to share before sending.',
      'The messaging service is provided by Meta Platforms Ireland Ltd. (Instagram), TikTok Technology Ltd. (Ireland) or X Internet Unlimited Company (Ireland), each processing your message as its own controller under its own privacy policy, which may include transfers outside the EU. If you prefer not to use these services, you cannot send proof for the program; joining and contributing to Cosurfing are not affected.',
      'Referrals: you only give us your friend’s account email if they agreed. We use it once, to find their Cosurfing account and check it is new and not yours, and then only keep the link between the two accounts, never the email address itself. We do not contact your friend because of it. Legal basis: our legitimate interest in preventing fake referrals (Art. 6 (1) (f) GDPR).',
      'Payout details (PayPal email or IBAN and account holder) are requested only after a reward was approved, and are used only to pay you (Art. 6 (1) (b) GDPR). We send the payment by hand through PayPal (PayPal (Europe) S.à r.l. et Cie, S.C.A., Luxembourg) or our bank.',
      'Program emails (spot reserved, decision, payment) are sent through Resend (Plus Five Thirty, Inc., USA).',
      'How long we keep it: we delete the screenshots, receipt photo and any friend’s email from the chat at the latest 30 days after the decision on the step (deleting the chat on our side; the platform’s own retention is set by the platform). Your username and platform are deleted 90 days after the last decision. Payout details are deleted 30 days after the last payment. The record of each payment (payee name, amount, date, method and reference) is kept for 10 years because tax law requires it (Art. 6 (1) (c) GDPR, § 147 AO). If you leave the program, we delete your proof from the chat without undue delay; if you delete your account, all program data is deleted except the payment records.',
      'Reviews you write while taking part are publicly labelled as written in the program (Art. 6 (1) (c) GDPR, § 5b (3) UWG).',
    ],
  },
  {
    title: '10. Transfers outside the EU',
    paragraphs: [
      'Some providers are based in the USA. Transfers rely on the EU-US Data Privacy Framework, where the provider is certified, or on the EU Standard Contractual Clauses (Art. 46 (2) (c) GDPR). We have data processing agreements with all processors.',
    ],
  },
  {
    title: '11. How long we keep data',
    paragraphs: [
      'Account data is kept until you delete your account. When you delete it, we delete your sign-in data, profile, profile picture, reviews and ratings, comments, reposts, saved places, collections, travels and trip photos, facts, speed tests, menus, offers, Wi‑Fi tips, suggestions and reports. Photos of places stay on Cosurfing without your name, as described in the Terms of Use. Data we must keep by law (such as payment records of the coffee program) is kept for the period required, then deleted. Technical rate-limit entries are deleted after 7 days.',
    ],
  },
  {
    title: '12. Your rights',
    paragraphs: [
      'You have the right to access (Art. 15 GDPR), rectification (Art. 16), erasure (Art. 17), restriction of processing (Art. 18), data portability (Art. 20) and to withdraw any consent with effect for the future (Art. 7 (3)).',
      'Right to object (Art. 21 GDPR): where we process data based on legitimate interests, you can object at any time for reasons arising from your particular situation.',
      `To use these rights, email ${OPERATOR.email}. You can delete your account yourself under Account → Delete account.`,
      'You can complain to a data protection authority, for example the Berliner Beauftragte für Datenschutz und Informationsfreiheit, Alt-Moabit 59–61, 10555 Berlin.',
    ],
  },
  {
    title: '13. Age',
    paragraphs: ['Cosurfing is meant for people aged 16 and older.'],
  },
];

export default function PrivacyScreen() {
  return (
    <LegalPage
      title="Privacy Policy"
      description="How Cosurfing (cosurfing.app), operated by Spacifik UG (haftungsbeschränkt), processes personal data."
      updated={PRIVACY_UPDATED}
      summary={SUMMARY}
      clauses={CLAUSES}
      contactLabel="Questions about your data:"
    />
  );
}

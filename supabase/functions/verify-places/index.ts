// Reads the website of discovery candidates (climbing gyms, hotels, hostels) and stores evidence that
// people can work there: a coworking area, laptops welcome, Wi-Fi, outlets, phone booths, a day pass,
// whether you can work without a membership or a room booking. Each piece of evidence keeps the
// page URL and the sentence it came from; save_discovery_result scores it and publishes, queues for
// review or holds the candidate (see the discovery pipeline migration).
//
// Reads the homepage plus up to two pages that look relevant (coworking, workspace, FAQ, amenities,
// prices). Respects robots.txt; unchanged pages (same content hash) are not re-assessed.
// Called every 2 minutes by pg_cron (public.invoke_crawler) while candidates are due.
// Deployed with verify_jwt = false; callers send the crawler secret.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  allowedByRobots,
  AMOUNT,
  classifyParked,
  CURRENCY,
  fetchPage,
  fetchText,
  findDayPass,
  htmlToText,
  isFailure,
  json,
  jsonLdNodes,
  normCurrency,
  openingHoursFromLd,
  type Page,
  parseAmount,
  RE_NO_LAPTOP,
  RE_PHONE_BOOTH,
  robotsRules,
  runPool,
  SKIP_HOSTS,
  snippetAround,
} from '../_shared/web.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Edge requests are cut off at 150 s wall clock and a small CPU budget: one call reads at most
// MAX_PER_RUN sites (pg_cron starts several calls a minute), and only the first MAX_HTML_CHARS of a
// page are analysed (hotel pages are often megabytes of markup).
const START_BUDGET_MS = 45_000;
const CANDIDATE_TIMEOUT_MS = 30_000;
const MAX_PER_RUN = 12;
const BATCH = 4;
const CONCURRENCY = 4;
const MAX_SUBPAGES = 2;
const MAX_HTML_CHARS = 300_000;

interface Candidate {
  id: string;
  category: 'active' | 'hotel' | 'campus';
  name: string;
  website: string;
  content_hash: string | null;
  country_code: string | null;
}

type Signal =
  | 'coworking_space'
  | 'laptop_friendly'
  | 'work_without_membership'
  | 'wifi'
  | 'power_outlets'
  | 'phone_booth'
  | 'day_pass'
  | 'seating'
  | 'lobby_workspace'
  | 'members_only'
  | 'no_laptops'
  | 'public_access'
  | 'visitor_registration'
  | 'study_space'
  | 'students_only';

interface Evidence {
  signal: Signal;
  url: string;
  snippet: string;
  language: string | null;
}

// ---------------------------------------------------------------------------
// Signals. Phrases in the languages of the cities on Cosurfing; each must say something about
// working there, not just mention a word ("prises" alone is also French for climbing holds).
// ---------------------------------------------------------------------------

const SIGNALS: Record<Signal, RegExp> = {
  coworking_space:
    /(co-?working(?:[\s-]?(?:space|area|zone|lounge|corner))?|espaces? (?:de )?(?:co)?travail|espaces? de coworking|work ?spaces?|work(?:ing)? (?:area|zone|lounge|corner)|arbeitspl[äa]tze|arbeitsbereich|arbeitsecke|espacios? de (?:co)?trabajo|zona de trabajo|spazi[oi] (?:di )?(?:co)?lavoro|area (?:di )?lavoro|espa[çc]os? de (?:co)?trabalho|[áa]rea de trabalho|werkplekken|flexwerkplek|przestrze[ńn] (?:do )?pracy|コワーキング|ワークスペース|코워킹|업무 ?공간|联合办公|共享办公|办公区)/i,
  laptop_friendly:
    /(laptop[\s-]friendly|laptops? (?:are |always )?welcome|bring (?:your|a) laptop|work (?:and|&|\+) climb|climb (?:and|&|\+|,) work|climb,? work,? chill|work between (?:sessions|climbs)|remote[\s-]work(?:ers?|ing)?|digital nomads?|work from (?:our|the) (?:lobby|lounge|caf[eé]|bar)|t[ée]l[ée]travail|(?:venir |pour )?travailler (?:au calme|sur place|dans nos)|bosser|homeoffice|home-office|mobiles arbeiten|teletrabajo|trabajo remoto|n[óo]madas digitales|lavoro da remoto|smart working|nomadi digitali|trabalho remoto|n[óo]madas digitais|thuiswerken|praca zdalna|リモートワーク|원격 ?근무|远程办公)/i,
  work_without_membership:
    /(open to (?:the public|everyone|all|non-?members|non-?guests|locals)|non-?(?:members|guests|residents) (?:are )?welcome|no (?:membership|booking|reservation|room booking) (?:needed|required|necessary)|without (?:a )?(?:membership|climbing|booking|reservation|room)|you don'?t need to (?:climb|stay|be a (?:member|guest))|pas (?:besoin )?de r[ée]servation(?: n[ée]cessaire)?|sans (?:abonnement|r[ée]servation|grimper)|ouvert (?:[àa] tous|au public)|accessible (?:[àa]|pour) tous|ohne (?:mitgliedschaft|reservierung|buchung|zu klettern)|f[üu]r alle (?:offen|ge[öo]ffnet)|auch f[üu]r nicht-?(?:mitglieder|g[äa]ste)|abierto (?:al p[úu]blico|a todos)|sin (?:membres[íi]a|reserva|necesidad de escalar)|aperto (?:a tutti|al pubblico)|senza (?:abbonamento|prenotazione)|aberto (?:ao p[úu]blico|a todos)|sem (?:reserva|assinatura))/i,
  wifi: /(wi-?fi|wlan|eduroam|wireless internet|(?:high[\s-]speed|fast|free|fibre|fiber) internet|internet (?:gratuit|gratis|haut d[ée]bit)|haut d[ée]bit|fibre optique|glasfaser|fibra [óo]ptica|connect[ée]e?,? vous pourrez surfer)/i,
  power_outlets:
    /(power (?:outlets?|sockets?|points?)|plug sockets?|(?:charging|charge) (?:points?|stations?|ports?)|usb (?:ports?|chargers?)|steckdosen|enchufes|prises? (?:[ée]lectriques?|de courant)|prises?[^.\n]{0,40}recharg|prese (?:elettriche|di corrente)|tomadas|stopcontacten|gniazdka|コンセント|콘센트|电源插座)/i,
  phone_booth: RE_PHONE_BOOTH,
  day_pass: /$^/,
  seating:
    /((?:hot|work(?:ing)?|standing|shared|communal|co-?working|flex) ?desks?\b|work(?:ing)? tables?|communal tables?|large tables?|big tables?|tables? (?:pour|to) (?:travailler|work)|grandes tables|schreibtische|arbeitstische|mesas (?:de|para) trabajar|tavoli (?:da|per) lavorare|mesas (?:de|para) trabalhar|werktafels)/i,
  // Hotels and hostels: a public space to sit and work in, not just a reception desk.
  lobby_workspace:
    /(lobby[\s-]?(?:bar|lounge|caf[eé]|living ?room|library|co-?working)|(?:hotel|guest|public|communal|shared|open|cosy|cozy|social|rooftop) lounges?|lounges? (?:area|bar|space)|common (?:rooms?|areas?|spaces?|lounges?)|communal (?:areas?|spaces?|lounges?|tables?)|public (?:spaces|areas)|living ?room (?:lobby|space|area)|social (?:space|hub|area)|salon (?:lounge|commun|de l'h[ôo]tel)|espaces? (?:communs?|lounge|d[ée]tente partag[ée]s?)|lobby (?:spacieux|chaleureux|convivial)|gemeinschafts(?:raum|r[äa]ume|bereich)|aufenthaltsr(?:aum|[äa]ume)|lobby-?(?:bereich|lounge)|zonas? comunes|sala com[uú]n|sal[óo]n (?:com[uú]n|lounge)|aree comuni|sala comune|zona lounge|[áa]reas? comuns|sala comum|gemeenschappelijke ruimte|ロビーラウンジ|(?:로비|공용) ?라운지|공용 공간|大堂吧)/i,
  members_only:
    /(members only|for members only|(?:residents|guests|hotel guests|subscribers) only|exclusively for (?:members|guests|residents|subscribers)|r[ée]serv[ée]e? (?:exclusivement )?aux (?:membres|abonn[ée]s|clients de l'h[ôo]tel|r[ée]sidents)|exclusivement r[ée]serv[ée]|nur f[üu]r (?:mitglieder|hotelg[äa]ste|g[äa]ste|bewohner)|s[óo]lo (?:para )?(?:socios|hu[ée]spedes|miembros)|solo per (?:soci|ospiti)|apenas para (?:s[óo]cios|h[óo]spedes))/i,
  no_laptops: RE_NO_LAPTOP,
  // Campus (university and college libraries, study spaces) only, see CAMPUS_ONLY.
  public_access:
    /(open to (?:the (?:general )?public|everyone|all visitors|visitors|non-?students|external (?:users|visitors)|members of the public|the wider community)|members of the public (?:are|can|may)|(?:visitors|external (?:users|visitors|readers)|non-?students|guests|the public) (?:are (?:also |always )?welcome|can (?:use|visit|study|access|come)|may (?:use|visit|access))|public (?:access|users)\b|walk-?in (?:users|visitors)|f[üu]r (?:alle|die [öo]ffentlichkeit|jede(?:n|rmann)) (?:offen|zug[äa]nglich|ge[öo]ffnet|nutzbar)|[öo]ffentlich zug[äa]nglich|auch (?:f[üu]r )?(?:nicht-?studierende|externe|g[äa]ste|b[üu]rger(?:innen)?|die [öo]ffentlichkeit)|externe (?:nutzer(?:innen)?|benutzer(?:innen)?|besucher(?:innen)?)|(?:steht|stehen) (?:allen|jedem|der [öo]ffentlichkeit) (?:offen|zur verf[üu]gung)|ouverte? (?:[àa] tous|au (?:grand )?public|aux lecteurs ext[ée]rieurs|aux publics ext[ée]rieurs)|lecteurs? ext[ée]rieurs?|publics? ext[ée]rieurs?|accessible (?:[àa] tous|au public)|abiert[ao] (?:al p[úu]blico|a (?:toda la ciudadan[íi]a|todos))|usuari[ao]s externos|p[úu]blico (?:en )?general|apert[ao] (?:al pubblico|a tutti|anche (?:agli )?esterni)|utenti esterni|aberta? (?:ao p[úu]blico|a todos|à comunidade)|(?:utilizadores|utilizadores|usu[áa]rios) externos|comunidade externa|toegankelijk voor (?:iedereen|het publiek)|open voor (?:iedereen|het publiek)|externe (?:gebruikers|bezoekers)|otwart[aey] dla (?:wszystkich|u[żz]ytkownik[óo]w spoza)|u[żz]ytkownicy zewn[ęe]trzni|学外(?:者|の方)(?:も|の)?(?:利用|入館)|一般(?:の方|利用者)|외부인(?:도)? ?(?:이용|출입)|일반인(?:도)? ?(?:이용|출입)|对外开放|校外(?:读者|人员)|社会读者)/i,
  visitor_registration:
    /((?:visitor|guest|external|day|reader'?s?|library|alumni|community|public|courtesy) (?:card|pass|ticket|membership|registration|borrower)s?\b(?! (?:holders? only))|register (?:as an? )?(?:external |guest |visiting )?(?:user|visitor|reader|member)|(?:sconul|walk-?in) access|day reader|g[äa]stekarte|gastkarte|gastnutzer|gastzugang|besucherausweis|benutzerausweis|bibliotheksausweis|leseausweis|tagesausweis|tageskarte|als externe?r? (?:nutzer|benutzer)(?:in)? (?:anmelden|registrieren)|carte (?:de lecteur|de visiteur|d.acc[eè]s|lecteur)|inscription (?:des )?(?:lecteurs|publics) ext[ée]rieurs|carn[ée] (?:de )?(?:usuari[oa]|lector|externo|de biblioteca)|tarjeta (?:de )?(?:usuari[oa]|lector|visitante)|tessera (?:della biblioteca|per esterni|di accesso)|cart[ãa]o (?:de )?(?:leitor|utilizador|visitante|biblioteca)|bibliotheekpas|bezoekerspas|gastpas|karta (?:czytelnika|biblioteczna)|入館証|利用証|열람증|출입증|阅览证|借书证)/i,
  study_space:
    /(study (?:spaces?|places?|areas?|rooms?|desks?|carrels?|zones?|seats?|hubs?)|(?:silent|quiet|group|individual|24.?h(?:our)?) (?:study|work(?:ing)?) (?:spaces?|areas?|rooms?|zones?)|reading rooms?|learning (?:commons|spaces?|centre|center)|(?:arbeits|lern|lese|einzel|gruppen)(?:pl[äa]tze|r[äa]ume|raum|bereiche?|kabinen)|lesesa(?:al|[äa]le)|stillarbeitsbereich|places? (?:de travail|assises|de lecture)|salles? (?:de lecture|de travail|d.[ée]tude|de travail en groupe)|espaces? de travail|puestos? de (?:estudio|lectura|trabajo)|salas? de (?:estudio|lectura|trabajo en grupo)|posti (?:studio|di studio|lettura)|sal[ae] (?:studio|lettura|di lettura)|lugares de estudo|salas? de (?:leitura|estudo)|studieplek(?:ken)?|stilteruimte|leeszaal|miejsc[ae] do (?:nauki|pracy)|czytelni[ae]|閲覧席|学習室|自習室|グループ学習室|열람실|자습실|스터디룸|阅览室|自习室|研讨室)/i,
  students_only:
    /((?:only|exclusively) (?:for|open to|available to) (?:current |registered |enrolled )?(?:students|members of the university|university members|staff and students|students and staff|faculty)|(?:students?|staff|university members|members of the university)(?: and (?:staff|students|faculty))? only\b|restricted to (?:current |registered )?(?:students|staff|university members|members of the university)|(?:valid |a )?(?:student|university|campus) (?:id|card) (?:is )?(?:required|needed|to enter)|not open to (?:the public|visitors|external)|no (?:public|external|visitor) access|closed to (?:the public|visitors|external)|nur (?:f[üu]r )?(?:studierende|angeh[öo]rige|hochschulangeh[öo]rige|universit[äa]tsangeh[öo]rige|mitglieder der (?:universit[äa]t|hochschule))|ausschlie[ßs]lich (?:f[üu]r )?(?:studierende|angeh[öo]rige)|r[ée]serv[ée]e?s? (?:exclusivement )?aux (?:[ée]tudiant|membres de l.universit|personnels? et [ée]tudiant)|uniquement (?:pour |aux )?(?:les )?[ée]tudiants|(?:s[óo]lo|solamente|[úu]nicamente|exclusivamente) (?:para )?(?:los )?(?:estudiantes|alumnos|miembros de la comunidad universitaria)|riservat[ao] (?:agli |ai )?(?:studenti|utenti istituzionali)|(?:solo|esclusivamente) (?:per )?(?:gli )?studenti|(?:apenas|exclusivamente|somente) (?:para )?(?:os )?(?:alunos|estudantes)|alleen (?:voor )?(?:studenten|medewerkers)|tylko dla (?:student[óo]w|pracownik[óo]w)|学内者(?:のみ|限定)|本学(?:学生|の学生及び教職員)(?:のみ|に限り)|재학생(?:만| 전용)|교내 ?구성원(?:만| 전용)|仅限(?:本校|校内)|仅对本校)/i,
};

const CAMPUS_ONLY = new Set<Signal>(['public_access', 'visitor_registration', 'study_space', 'students_only']);
const CAMPUS_SHARED = new Set<Signal>(['wifi', 'power_outlets', 'phone_booth', 'seating', 'no_laptops']);

// A hotel only counts when the workspace talk is about the hotel itself, so these must appear near
// the coworking or remote-work phrase on hotel pages.
const HOTEL_CONTEXT = /(lobby|lounge|hall|common (?:area|room)|caf[eé]|bar|restaurant|rooftop|library|guests|visitors|locals|hostel|hotel|h[ôo]tel|hall d'accueil|empfang|vestíbulo|recepci[óo]n)/i;

// "Members only" counts when it is about the place to work, not about courses, the pool or parking.
const RESTRICTED_LOUNGE = /(executive|club (?:lounge|floor|level)|exclusive|guests? only|members? only|vip|r[ée]serv[ée]e? aux|uniquement|nur f[üu]r|투숙객 전용|전용 라운지|宿泊者専用|行政)/i;
const WORK_CONTEXT = /(co-?work|work|travail|arbeit|trabaj|lavor|trabalh|lobby|lounge|common (?:room|area)|espace|space|wi-?fi|laptop|ordinateur|desk|bureau)/i;

// "Open to all our annual members" is the opposite of open to everyone.
const MEMBERS_AFTER = /^[^.\n]{0,25}(abonn|membre|member|subscri|mitglied|socio|soci\b|s[óo]cio|guest|g[äa]ste|client|resident|hu[ée]sped|ospit|h[óo]sped)/i;

// Links worth one more request, best first.
const CAMPUS_SUBPAGE_LINKS: RegExp[] = [
  /(visitor|guest|external|extern|public|non-?student|alumni|besuch|g[äa]ste|gast|externe|ext[ée]rieur|lecteurs|usuarios-?externos|esterni|externos|bezoek|学外|一般|외부|校外|access|zugang|acc[eè]s|acceso|accesso|acesso|toegang|who-?can|benutzung|inscription|registr|anmeld)/i,
  /(study|spaces|lern|arbeitspl|lesesa|reading|salle|sala|estud|studio|studie|czytel|閲覧|열람|阅览|自习|facilit|services|ausstattung|[ée]quipements)/i,
  /(opening|hours|[öo]ffnungszeiten|horaires|horario|orari|hor[áa]rio|openingstijden|開館|운영|开放时间)/i,
];

const SUBPAGE_LINKS: RegExp[] = [
  /(co-?working|workspace|work-?space|remote|nomad|t[ée]l[ée]travail|travailler|arbeiten|trabajar|lavorare|trabalhar)/i,
  /(faq|infos?|services|amenit|facilit|[ée]quipements|ausstattung|instalaciones|servizi|lobby|lounge|common)/i,
  /(pric|tarif|preise|precios|prezzi|pre[çc]os|offres|offers|day-?pass|abonnements?|memberships?)/i,
];

/** "Coworking 10€ … une journée de travail": a coworking price named next to "day". */
function findCoworkingDayPrice(text: string): { amount: number; currency: string; snippet: string } | null {
  const patterns = [
    new RegExp(`co-?working[^\\d]{0,20}?${CURRENCY}\\s?${AMOUNT}`, 'gi'),
    new RegExp(`co-?working[^\\d]{0,20}?${AMOUNT}\\s?${CURRENCY}`, 'gi'),
  ];
  for (let i = 0; i < patterns.length; i++) {
    for (const m of text.matchAll(patterns[i]!)) {
      const after = text.slice(m.index!, m.index! + m[0].length + 90).toLowerCase();
      if (!/(day|jour|journ[ée]e|tag\b|d[ií]a|giorn|dia\b|dag\b|dzie[ńn])/.test(after)) continue;
      if (/(month|mois|monat|mes\b|mese|week|semaine|woche|semana)/.test(after)) continue;
      const [a, b] = m.slice(1);
      const amount = parseAmount(i === 0 ? b! : a!);
      const currency = normCurrency(i === 0 ? a! : b!);
      if (!amount) continue;
      if (['EUR', 'USD', 'GBP', 'CHF'].includes(currency) && (amount < 3 || amount > 100)) continue;
      return { amount, currency, snippet: snippetAround(text, m.index!, m[0].length) };
    }
  }
  return null;
}

function pageLanguage(html: string): string | null {
  const lang = html.match(/<html[^>]*\slang=["']?([a-zA-Z-]{2,8})/i)?.[1];
  return lang ? lang.slice(0, 8).toLowerCase() : null;
}

function readSignals(page: Page, text: string, category: Candidate['category']): { evidence: Evidence[]; facts: Record<string, unknown> } {
  const language = pageLanguage(page.text);
  const evidence: Evidence[] = [];
  const facts: Record<string, unknown> = {};

  for (const [signal, re] of Object.entries(SIGNALS) as [Signal, RegExp][]) {
    if (signal === 'day_pass') continue;
    if (signal === 'lobby_workspace' && category !== 'hotel') continue;
    // Campus pages: the access and study signals plus Wi-Fi, outlets, phone booths, seats and a
    // laptop ban. Other places never get the campus signals.
    if (category === 'campus' ? !CAMPUS_ONLY.has(signal) && !CAMPUS_SHARED.has(signal) : CAMPUS_ONLY.has(signal)) continue;
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of text.matchAll(global)) {
      const index = m.index!;
      // A bare menu item ("Coworking") says nothing about this venue; the line must say more.
      const lineStart = text.lastIndexOf('\n', index) + 1;
      const lineEnd = text.indexOf('\n', index) === -1 ? text.length : text.indexOf('\n', index);
      if (text.slice(lineStart, lineEnd).trim().length <= m[0].length + 3) continue;
      if (signal === 'work_without_membership' && MEMBERS_AFTER.test(text.slice(index + m[0].length))) continue;
      if (signal === 'lobby_workspace' && RESTRICTED_LOUNGE.test(text.slice(Math.max(0, index - 80), index + m[0].length + 80))) continue;
      if (signal === 'members_only' && !WORK_CONTEXT.test(text.slice(Math.max(0, index - 120), index + m[0].length + 120))) continue;
      if (category === 'hotel' && (signal === 'coworking_space' || signal === 'laptop_friendly')) {
        const around = text.slice(Math.max(0, index - 160), index + m[0].length + 160);
        if (!HOTEL_CONTEXT.test(around)) continue;
      }
      evidence.push({ signal, url: page.url, snippet: snippetAround(text, index, m[0].length), language });
      break;
    }
  }

  const coworkingPrice = findCoworkingDayPrice(text);
  const dayPass = coworkingPrice
    ? { value: { amount: coworkingPrice.amount, currency: coworkingPrice.currency }, snippet: coworkingPrice.snippet }
    : category === 'active'
      ? findDayPass(text, page.url)
      : null;
  if (dayPass?.snippet) {
    evidence.push({ signal: 'day_pass', url: page.url, snippet: dayPass.snippet, language });
    facts.day_pass = dayPass.value;
  }

  // Hotel pages list restaurant and spa hours; a lobby has its own (usually always open).
  for (const node of category === 'active' || category === 'campus' ? jsonLdNodes(page.text) : []) {
    const oh = openingHoursFromLd(node);
    if (oh) {
      facts.opening_hours = oh.slice(0, 300);
      break;
    }
  }
  return { evidence, facts };
}

function clip<T>(page: T): T {
  const text = (page as { text?: unknown }).text;
  return typeof text === 'string' && text.length > MAX_HTML_CHARS ? ({ ...page, text: text.slice(0, MAX_HTML_CHARS) } as T) : page;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function relevantLinks(html: string, base: URL, category: Candidate['category']): string[] {
  const found: { url: string; rank: number }[] = [];
  const ranks = category === 'campus' ? CAMPUS_SUBPAGE_LINKS : SUBPAGE_LINKS;
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = m[1]!;
    const label = m[2]!.replace(/<[^>]+>/g, ' ');
    const rank = ranks.findIndex((re) => re.test(href) || re.test(label));
    if (rank < 0) continue;
    try {
      const u = new URL(href, base);
      u.hash = '';
      if (u.hostname.replace(/^www\./, '') !== base.hostname.replace(/^www\./, '')) continue;
      if (!/^https?:$/.test(u.protocol) || /\.(pdf|jpe?g|png|webp|zip)$/i.test(u.pathname)) continue;
      if (u.pathname === base.pathname) continue;
      if (!found.some((f) => f.url === u.toString())) found.push({ url: u.toString(), rank });
    } catch {
      // ignore malformed links
    }
  }
  return found.sort((a, b) => a.rank - b.rank).slice(0, MAX_SUBPAGES).map((f) => f.url);
}

// ---------------------------------------------------------------------------
// Job loop
// ---------------------------------------------------------------------------

type Status = 'done' | 'failed' | 'blocked' | 'skipped' | 'dead';

async function verifyOne(sb: SupabaseClient, c: Candidate) {
  let status = 'failed' as Status;
  let error: string | undefined;
  const evidence: Evidence[] = [];
  let facts: Record<string, unknown> = {};
  let hash: string | null = null;
  let workingUrl: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      readSite(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), CANDIDATE_TIMEOUT_MS);
      }),
    ]);
  } catch (e) {
    status = 'failed';
    error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  } finally {
    clearTimeout(timer);
  }

  const { data, error: saveError } = await sb.rpc('save_discovery_result', {
    p_id: c.id,
    p_status: status,
    p_evidence: status === 'done' ? evidence : [],
    p_facts: status === 'done' ? facts : {},
    p_content_hash: status === 'done' ? hash : null,
    p_website: workingUrl,
    p_error: error ?? null,
  });
  if (saveError) return { id: c.id, name: c.name, status: 'save_failed', error: saveError.message };
  return {
    id: c.id,
    name: c.name,
    status,
    signals: [...new Set(evidence.map((e) => e.signal))],
    result: data as Record<string, unknown> | null,
    error,
  };

  async function readSite() {
    const url = new URL(c.website);
    if (SKIP_HOSTS.test(url.hostname)) {
      status = 'skipped';
      return;
    }
    const rules = await robotsRules(url.origin);
    if (!allowedByRobots(rules, url)) {
      status = 'blocked';
      return;
    }
    let page = clip(await fetchPage(url.toString()));
    if (isFailure(page) && page.dead && (url.pathname !== '/' || url.search)) {
      const home = clip(await fetchPage(url.origin + '/'));
      if (!isFailure(home)) workingUrl = url.origin + '/';
      if (!isFailure(home) || !home.dead) page = home;
    }
    if (isFailure(page)) {
      status = page.dead ? 'dead' : 'failed';
      error = page.reason;
      return;
    }
    if (!/html|xml/i.test(page.type || 'text/html') || classifyParked(page.text, page.url)) {
      status = 'dead';
      error = 'no venue website';
      return;
    }

    const pages: Page[] = [page];
    for (const link of relevantLinks(page.text, new URL(page.url), c.category)) {
      if (!allowedByRobots(rules, new URL(link))) continue;
      const sub = await fetchText(link).catch(() => null);
      if (sub && !isFailure(sub) && /html/i.test(sub.type || 'text/html')) pages.push(clip(sub));
    }

    const seen = new Set<string>();
    const texts = pages.map((p) => htmlToText(p.text));
    for (const [i, p] of pages.entries()) {
      const read = readSignals(p, texts[i]!, c.category);
      for (const e of read.evidence) {
        const key = `${e.signal} ${e.url}`;
        if (seen.has(key)) continue;
        seen.add(key);
        evidence.push(e);
      }
      facts = { ...read.facts, ...facts };
    }
    const signals = new Set(evidence.map((e) => e.signal));
    if (signals.has('wifi')) facts.wifi = 'yes';
    if (signals.has('power_outlets')) facts.power_outlets = 'some';
    if (signals.has('phone_booth')) facts.calls = 'yes';
    if (signals.has('work_without_membership')) facts.non_guest_work = 'yes';
    else if (signals.has('members_only')) facts.non_guest_work = 'no';

    hash = await sha256(texts.join('\n'));
    status = 'done';
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const secret = req.headers.get('x-crawler-secret') ?? '';
  const { data: ok } = await sb.rpc('check_crawler_secret', { p_secret: secret });
  if (!secret || ok !== true) return json({ error: 'unauthorized' }, 401);

  const started = Date.now();
  const results: Awaited<ReturnType<typeof verifyOne>>[] = [];
  while (Date.now() - started < START_BUDGET_MS && results.length < MAX_PER_RUN) {
    const { data, error } = await sb.rpc('claim_discovery_candidates', { p_limit: Math.min(BATCH, MAX_PER_RUN - results.length) });
    if (error) return json({ error: error.message, results }, 500);
    const batch = (data as Candidate[] | null) ?? [];
    if (!batch.length) break;
    results.push(...(await runPool(batch, CONCURRENCY, (c) => verifyOne(sb, c))));
  }
  const counts: Record<string, number> = {};
  for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
  return json({ ok: true, processed: results.length, ms: Date.now() - started, counts, results });
});

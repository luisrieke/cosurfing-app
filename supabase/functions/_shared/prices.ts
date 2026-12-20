// Desk and office prices that a coworking states on its own website: flex desk, fixed desk and
// private office per month, and a day pass laid out as a pricing card ("Tagespass / 19 € / pro Tag").
// Pricing cards are split over several lines by htmlToText, so each match looks at a window after
// the plan's name, up to the name of the next plan, and needs a month (or day) unit after the amount.

import { AMOUNT, CURRENCY, type Fact, normCurrency, parseAmount, snippetAround } from './web.ts';

export type PriceKind = 'flex_desk_month' | 'fixed_desk_month' | 'private_office_month' | 'day_pass';
export type Price = { amount: number; currency: string };

const KIND_WORDS: Record<PriceKind, string> = {
  flex_desk_month: String.raw`flex[\s-]?desk|hot[\s-]?desk(?:ing)?|flexible?r?n? (?:arbeits)?platz|flex(?:ibler)?[\s-]?arbeitsplatz|coworking[\s-]?(?:membership|mitgliedschaft|platz|arbeitsplatz|flat|monat)|open[\s-]?space[\s-]?(?:desk|membership)|bureau flexible|poste (?:nomade|flexible)|puesto flexible|escritorio flexible|mesa flexible|postazione flessibile|posto flessibile`,
  fixed_desk_month: String.raw`fix(?:ed)?[\s-]?desk|dedicated[\s-]?desk|resident[\s-]?desk|permanent[\s-]?desk|fester? (?:arbeits)?platz|fix(?:er)?[\s-]?arbeitsplatz|eigene[rn]? schreibtisch|bureau fixe|poste fixe|puesto fijo|escritorio fijo|mesa fija|postazione fissa|posto fisso`,
  private_office_month: String.raw`private[\s-]?offices?|privat[\s-]?b[üu]ros?|einzelb[üu]ros?|eigene[sn]? b[üu]ros?|team[\s-]?(?:office|b[üu]ro)s?|bureaux? priv(?:é|atif)s?|oficinas? privadas?|despachos? privados?|uffici? privat[oi]|escrit[óo]rios? privativos?`,
  day_pass: String.raw`day[\s-]?pass|daily pass|day ticket|tagespass|tageskarte|tagesticket|pase (?:de |por )?d[ií]a|passe? (?:à la )?journ[ée]e?|giornaliero|di[áa]ria`,
};

const MONTH_UNIT = String.raw`(?:(?:/|per|pro|por|par|a|an|the|al|au|each)\s?)?(?:month|mo|mth|monat|mes|mois|mese|m[êe]s|maand)\b|monthly|monatlich|mensual|mensuel|mensile|mensal|p\.\s?m\.|pcm\b`;
const DAY_UNIT = String.raw`(?:(?:/|per|pro|por|par|a|an|the|al|au|each)\s?)(?:day|tag|d[ií]a|jour|dia|giorno)\b|daily|t[äa]glich`;
const OTHER_UNIT = /(week|woche|semana|semaine|settimana|hour|stunde|std\b|hora|heure|\/h\b|year|jahr|año|an\b|anno|ano\b)/i;
// Prices for things that are not a desk or an office.
const NOT_A_DESK = /(parking|stellplatz|parkplatz|locker|schlie(?:ß|ss)fach|virtual office|virtuelles? b[üu]ro|business address|gesch[äa]ftsadresse|postadresse|firmensitz|mailbox|domicil|domiciliation|meeting|besprechung|konferenz|conference|event|seminar|workshop|reuni|r[ée]union|riunion)/i;

const ALL_WORDS = new RegExp(Object.values(KIND_WORDS).join('|'), 'gi');
const WINDOW = 220;

/** Plausible range for prices in EUR, USD, GBP or CHF; other currencies are not range-checked. */
const RANGE: Record<PriceKind, [number, number]> = {
  flex_desk_month: [30, 1500],
  fixed_desk_month: [50, 2500],
  private_office_month: [100, 25000],
  day_pass: [3, 150],
};

function windowAfter(text: string, start: number, end: number): string {
  let w = text.slice(end, end + WINDOW);
  // Stop at the next plan name, so "Flex Desk … Fix Desk 300 €/Monat" is not read as a flex desk price.
  ALL_WORDS.lastIndex = 0;
  const next = ALL_WORDS.exec(w);
  if (next) w = w.slice(0, next.index);
  return text.slice(start, end) + w;
}

function priceIn(window: string, kind: PriceKind): { price: Price; index: number; length: number } | null {
  const unit = kind === 'day_pass' ? DAY_UNIT : MONTH_UNIT;
  const patterns: [RegExp, boolean][] = [
    [new RegExp(`${CURRENCY}\\s?${AMOUNT}([^\\d]{0,40}?)(?:${unit})`, 'i'), true],
    [new RegExp(`${AMOUNT}\\s?${CURRENCY}([^\\d]{0,40}?)(?:${unit})`, 'i'), false],
  ];
  // A day pass card often shows only "19 €" under its name; the name already says "one day".
  if (kind === 'day_pass') {
    patterns.push([new RegExp(`${CURRENCY}\\s?${AMOUNT}()`, 'i'), true], [new RegExp(`${AMOUNT}\\s?${CURRENCY}()`, 'i'), false]);
  }
  let best: { price: Price; index: number; length: number } | null = null;
  for (const [re, currencyFirst] of patterns) {
    const m = window.match(re);
    if (!m || m.index === undefined) continue;
    const [a, b, between] = m.slice(1);
    if (OTHER_UNIT.test(between ?? '')) continue;
    if (kind === 'day_pass' && /(month|monat|mes|mois|mese|week|woche)/i.test(window.slice(m.index, m.index + m[0].length + 25))) continue;
    if (NOT_A_DESK.test(window.slice(0, m.index))) continue;
    const amount = parseAmount(currencyFirst ? b! : a!);
    const currency = normCurrency(currencyFirst ? a! : b!);
    if (!amount) continue;
    if (['EUR', 'USD', 'GBP', 'CHF'].includes(currency)) {
      const [min, max] = RANGE[kind];
      if (amount < min || amount > max) continue;
    }
    if (!best || m.index < best.index) best = { price: { amount, currency }, index: m.index, length: m[0].length };
  }
  return best;
}

/** The first plausible price of each kind; `day_pass` only where the one-line day pass search found none. */
export function findPlanPrices(text: string, url: string, kinds: PriceKind[]): Partial<Record<PriceKind, Fact<Price>>> {
  const out: Partial<Record<PriceKind, Fact<Price>>> = {};
  for (const kind of kinds) {
    const re = new RegExp(KIND_WORDS[kind], 'gi');
    for (const m of text.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      const window = windowAfter(text, start, end);
      const hit = priceIn(window, kind);
      if (!hit) continue;
      out[kind] = {
        value: hit.price,
        snippet: snippetAround(text.replace(/\n/g, ' '), start, Math.min(hit.index + hit.length, 200)),
        url,
      };
      break;
    }
  }
  return out;
}

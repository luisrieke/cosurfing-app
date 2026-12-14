/**
 * Standard mobile carriers per country (ISO 3166-1 alpha-2), offered as choices on mobile data
 * speed tests so the same network is not spelled five different ways. Anything else can still be
 * typed in. Aliases catch the spellings members entered before the list existed.
 */
interface CarrierEntry {
  name: string;
  aliases?: string[];
}

type Entry = string | CarrierEntry;

const BY_COUNTRY: Record<string, Entry[]> = {
  DE: [
    { name: 'Telekom', aliases: ['Deutsche Telekom', 'T-Mobile', 'Magenta', 'congstar'] },
    { name: 'Vodafone', aliases: ['Vodafone DE'] },
    { name: 'O2', aliases: ['O2 Telefonica', 'Telefonica', 'Telefónica', 'Aldi Talk', 'Blau'] },
    { name: '1&1', aliases: ['1und1', '1 & 1'] },
  ],
  AT: [{ name: 'A1' }, { name: 'Magenta', aliases: ['Magenta Telekom', 'T-Mobile'] }, { name: 'Drei', aliases: ['3', 'Hutchison'] }],
  CH: ['Swisscom', 'Sunrise', 'Salt'],
  FR: ['Orange', 'SFR', { name: 'Bouygues Telecom', aliases: ['Bouygues'] }, { name: 'Free', aliases: ['Free Mobile'] }],
  ES: [{ name: 'Movistar', aliases: ['Telefonica', 'Telefónica'] }, 'Vodafone', 'Orange', 'Yoigo', 'Digi'],
  PT: ['MEO', 'NOS', 'Vodafone', 'Digi'],
  IT: ['TIM', 'Vodafone', { name: 'WindTre', aliases: ['Wind Tre', 'Wind', 'Tre'] }, 'Iliad', 'Fastweb'],
  GB: ['EE', 'Vodafone', 'O2', { name: 'Three', aliases: ['3'] }, 'giffgaff'],
  IE: ['Vodafone', { name: 'Three', aliases: ['3'] }, 'Eir'],
  NL: ['KPN', 'Vodafone', { name: 'Odido', aliases: ['T-Mobile'] }],
  BE: ['Proximus', 'Orange', 'Telenet', 'Digi'],
  LU: ['POST', 'Tango', 'Orange'],
  PL: ['Orange', 'Play', 'Plus', 'T-Mobile'],
  CZ: ['T-Mobile', 'O2', 'Vodafone'],
  SK: ['Orange', 'Telekom', 'O2', '4ka'],
  HU: ['Telekom', 'Yettel', 'One'],
  HR: [{ name: 'Hrvatski Telekom', aliases: ['HT', 'Telekom'] }, 'A1', 'Telemach'],
  SI: [{ name: 'Telekom Slovenije', aliases: ['Telekom'] }, 'A1', 'Telemach'],
  RS: ['Yettel', 'A1', 'mts'],
  RO: ['Orange', 'Vodafone', 'Digi'],
  BG: ['A1', 'Yettel', 'Vivacom'],
  GR: ['Cosmote', 'Vodafone', 'Nova'],
  CY: ['Cyta', 'Epic', 'PrimeTel', 'Cablenet'],
  MT: ['Epic', 'GO', 'Melita'],
  DK: ['YouSee', 'Telia', 'Telenor', { name: '3', aliases: ['Three'] }],
  SE: ['Telia', 'Tele2', 'Telenor', { name: 'Tre', aliases: ['3', 'Three'] }],
  NO: ['Telenor', 'Telia', 'Ice'],
  FI: ['Elisa', 'Telia', 'DNA'],
  IS: ['Síminn', 'Nova', 'Vodafone'],
  EE: ['Telia', 'Elisa', 'Tele2'],
  LV: ['LMT', 'Tele2', 'Bite'],
  LT: ['Telia', 'Bite', 'Tele2'],
  TR: ['Turkcell', 'Vodafone', 'Türk Telekom'],
  UA: ['Kyivstar', 'Vodafone', 'lifecell'],
  GE: ['Magti', 'Silknet', 'Cellfie'],
  RU: ['MTS', 'MegaFon', 'Beeline', { name: 'T2', aliases: ['Tele2'] }],
  US: ['Verizon', 'AT&T', 'T-Mobile', 'Google Fi', 'Mint Mobile'],
  CA: ['Rogers', 'Bell', 'Telus', 'Freedom', 'Fido', 'Koodo'],
  MX: ['Telcel', 'AT&T', 'Movistar'],
  BR: ['Vivo', 'Claro', 'TIM'],
  AR: ['Personal', 'Claro', 'Movistar'],
  CO: ['Claro', 'Movistar', 'Tigo', 'WOM'],
  CL: ['Entel', 'Movistar', 'Claro', 'WOM'],
  PE: ['Claro', 'Movistar', 'Entel', 'Bitel'],
  CR: ['Kölbi', 'Claro', 'Liberty'],
  CN: ['China Mobile', 'China Unicom', 'China Telecom'],
  JP: [{ name: 'NTT Docomo', aliases: ['Docomo'] }, 'au', 'SoftBank', 'Rakuten Mobile'],
  KR: [{ name: 'SK Telecom', aliases: ['SKT'] }, 'KT', 'LG U+'],
  TW: ['Chunghwa Telecom', 'Taiwan Mobile', 'FarEasTone'],
  HK: ['CSL', 'SmarTone', '3', 'China Mobile'],
  IN: ['Jio', 'Airtel', { name: 'Vi', aliases: ['Vodafone Idea', 'Vodafone'] }],
  ID: ['Telkomsel', 'Indosat', 'XL'],
  TH: ['AIS', 'True', 'dtac'],
  VN: ['Viettel', 'Vinaphone', 'MobiFone'],
  MY: ['CelcomDigi', 'Maxis', 'U Mobile', 'Unifi'],
  PH: ['Globe', 'Smart', 'DITO'],
  SG: ['Singtel', 'StarHub', 'M1', 'SIMBA'],
  LK: ['Dialog', 'Mobitel', 'Hutch'],
  AE: [{ name: 'e&', aliases: ['Etisalat'] }, 'du'],
  IL: ['Partner', 'Cellcom', 'Pelephone', 'HOT mobile'],
  IR: [{ name: 'Hamrah-e Aval', aliases: ['MCI'] }, 'Irancell', 'RighTel'],
  MA: ['Maroc Telecom', 'Orange', 'inwi'],
  EG: ['Vodafone', 'Orange', { name: 'e&', aliases: ['Etisalat'] }, 'WE'],
  ZA: ['Vodacom', 'MTN', 'Cell C', 'Telkom'],
  KE: ['Safaricom', 'Airtel'],
  NG: ['MTN', 'Airtel', 'Glo'],
  AU: ['Telstra', 'Optus', 'Vodafone'],
  NZ: [{ name: 'One NZ', aliases: ['Vodafone'] }, 'Spark', '2degrees'],
};

/** Travel eSIMs work in any country. */
const ESIMS: Entry[] = ['Airalo', 'Holafly', 'Saily', 'Ubigi'];

const entry = (e: Entry): CarrierEntry => (typeof e === 'string' ? { name: e } : e);

/** Lowercase letters and digits only, without anything in brackets. */
function key(s: string): string {
  return s
    .replace(/\(.*?\)/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9+]/g, '');
}

export function carriersFor(countryCode: string | null | undefined): { local: string[]; esim: string[] } {
  const local = (countryCode && BY_COUNTRY[countryCode.toUpperCase()]) || [];
  return { local: local.map((e) => entry(e).name), esim: ESIMS.map((e) => entry(e).name) };
}

/**
 * The standard name for what a member typed ("telekom", "Free mobile (Internet provider)"), or the
 * trimmed input when it is not on the list. Carriers of the given country win over other countries.
 */
export function normalizeCarrier(input: string, countryCode?: string | null): string {
  const trimmed = input.trim();
  const k = key(trimmed);
  if (!k) return trimmed;
  const matches = (e: CarrierEntry) => {
    const keys = [e.name, ...(e.aliases ?? [])].map(key);
    return keys.includes(k) || keys.some((a) => a.length >= 3 && k.startsWith(a) && /^(mobile?|telecom|telekom|de)?$/.test(k.slice(a.length)));
  };
  const pools: Entry[][] = [
    (countryCode && BY_COUNTRY[countryCode.toUpperCase()]) || [],
    ESIMS,
    ...Object.values(BY_COUNTRY),
  ];
  for (const pool of pools) {
    const hit = pool.map(entry).find(matches);
    if (hit) return hit.name;
  }
  return trimmed;
}

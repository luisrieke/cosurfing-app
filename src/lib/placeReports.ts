import type { IconName } from '@/components/ui/Icon';
import type { LaptopSource } from '@/lib/hours';
import { strings } from '@/lib/strings';
import type { NoWorkReason, Place, PlaceContacts, PlaceReportKind } from '@/lib/types';

interface ReportKindInfo {
  label: string;
  icon: IconName;
  placeholder: string;
  /** What the place page shows today, so the reporter can see what they are correcting. */
  current?: (place: Place, contacts: PlaceContacts | null) => string | null;
}

const s = strings.report;

export const REPORT_KINDS: Record<PlaceReportKind, ReportKindInfo> = {
  no_work: { label: s.kindNoWork, icon: 'slash', placeholder: s.noWorkPlaceholder },
  name: { label: s.kindName, icon: 'type', placeholder: s.namePlaceholder, current: (p) => p.name },
  address: { label: s.kindAddress, icon: 'home', placeholder: s.addressPlaceholder, current: (p) => p.address },
  location: { label: s.kindLocation, icon: 'map-pin', placeholder: s.locationPlaceholder },
  hours: { label: s.kindHours, icon: 'clock', placeholder: s.hoursPlaceholder, current: (p) => p.opening_hours },
  contact: {
    label: s.kindContact,
    icon: 'globe',
    placeholder: s.contactPlaceholder,
    current: (p, c) =>
      [p.website, c?.phone ?? p.phone, c?.email, c?.instagram ? `@${c.instagram}` : null].filter(Boolean).join(' · ') || null,
  },
  closed: { label: s.kindClosed, icon: 'x-circle', placeholder: s.closedPlaceholder },
  other: { label: s.kindOther, icon: 'edit-3', placeholder: s.placeholder },
};

export const REPORT_KIND_ORDER = Object.keys(REPORT_KINDS) as PlaceReportKind[];

export function isReportKind(value: unknown): value is PlaceReportKind {
  return typeof value === 'string' && value in REPORT_KINDS;
}

const NO_WORK_ICONS: Record<NoWorkReason, IconName> = {
  not_allowed: 'slash',
  no_seating: 'shopping-bag',
  too_crowded: 'users',
  too_loud: 'volume-2',
  no_wifi_power: 'wifi-off',
  bar: 'wine',
  restaurant: 'utensils',
  bakery: 'croissant',
  unsuitable: 'thumbs-down',
};

export const NO_WORK_REASONS: Record<NoWorkReason, { label: string; hint: string; icon: IconName; body: string }> = Object.fromEntries(
  (Object.keys(NO_WORK_ICONS) as NoWorkReason[]).map((r) => [r, { ...s.noWorkReasons[r], icon: NO_WORK_ICONS[r] }]),
) as Record<NoWorkReason, { label: string; hint: string; icon: IconName; body: string }>;

export const NO_WORK_REASON_ORDER = Object.keys(NO_WORK_ICONS) as NoWorkReason[];

/**
 * What to show on a place where you cannot work (see workForbidden in src/lib/hours.ts). Places marked
 * before reasons existed only ever meant "laptops not allowed".
 */
export function noWorkNotice(reason: NoWorkReason | null | undefined, source: LaptopSource | null | undefined) {
  const r = reason ?? 'not_allowed';
  const m = strings.map;
  return {
    reason: r,
    title: m.noWorkTitle[r],
    short: m.noWorkShort[r],
    body: (source === 'team' ? m.noWorkBodyTeam : m.noWorkBodyVenue)[r],
    tone: r === 'not_allowed' ? ('danger' as const) : ('warning' as const),
  };
}

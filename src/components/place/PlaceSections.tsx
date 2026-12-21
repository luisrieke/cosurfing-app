import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ImageViewer } from '@/components/ImageViewer';
import { ReportButton } from '@/components/ReportButton';
import { Stars } from '@/components/Reviews';
import { TransparencyLink } from '@/components/TransparencyLink';
import { Badge, ExternalLink, Icon, type IconName, Text } from '@/components/ui';
import type { FactVoteStatus } from '@/hooks/useFactVoting';
import {
  ACCESS_VALUES,
  CHOICE_FACT_VALUES,
  choiceFactLabel,
  communityFact,
  effectiveAccess,
  effectiveChoice,
  FACT_KEYS,
  factAppliesTo,
  factChoices,
  formatFactValue,
  passNote,
  summarizeFacts,
  type ChoiceFactKey,
  type FactSummary,
} from '@/lib/facts';
import { factVotes, leadingVote, voteId } from '@/lib/factVotes';
import { dayPassLabel, formatDate, formatMbps, formatMoney, hostFromUrl } from '@/lib/format';
import { menuUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, scoreColor, spacing } from '@/lib/theme';
import type {
  FactKey,
  FactValue,
  MenuKind,
  MenuPriceItem,
  MenuPrices,
  Place,
  PlaceMenu,
  PlaceOffer,
  PlaceFactEntry,
  PlaceCategory,
  PlaceRatingStats,
  PlaceReview,
  PlaceWifiNote,
  SpeedTest,
  WebFacts,
} from '@/lib/types';

type Tone = 'good' | 'okay' | 'bad' | 'neutral' | 'unknown';

const toneColor: Record<Tone, string> = {
  good: colors.success,
  okay: colors.warning,
  bad: colors.danger,
  neutral: colors.text,
  unknown: colors.textFaint,
};

// ---------------------------------------------------------------------------
// Score breakdown
// ---------------------------------------------------------------------------

const SCORE_PARTS: { key: 'reviews' | 'wifi' | 'facts' | 'completeness' | 'category'; weight: number }[] = [
  { key: 'reviews', weight: 65 },
  { key: 'wifi', weight: 10 },
  { key: 'facts', weight: 10 },
  { key: 'completeness', weight: 10 },
  { key: 'category', weight: 5 },
];

export function ScoreBreakdownCard({ place }: { place: Place }) {
  const b = place.score_breakdown;
  if (!b) return null;
  return (
    <View style={styles.box}>
      {SCORE_PARTS.map(({ key, weight }) => {
        const v = Number(b[key] ?? 0);
        const empty = key === 'reviews' && place.review_count === 0;
        return (
          <View key={key} style={styles.barRow}>
            <Text variant="small" style={styles.barLabel}>
              {strings.place.scoreParts[key]}
              <Text variant="caption" tone="faint">
                {`  ${weight}%`}
              </Text>
            </Text>
            <View style={styles.barTrack}>
              {empty ? null : (
                <View style={[styles.barFill, { width: `${Math.max(2, v * 10)}%`, backgroundColor: scoreColor(v) }]} />
              )}
            </View>
            <Text variant="smallStrong" style={styles.barValue} tone={empty ? 'faint' : 'default'}>
              {empty ? '–' : v.toFixed(1)}
            </Text>
          </View>
        );
      })}
      <Text variant="caption" tone="muted">
        {strings.place.scoreExplainer}
      </Text>
      <TransparencyLink />
    </View>
  );
}

function scorePartWhy(key: (typeof SCORE_PARTS)[number]['key'], place: Place): string {
  const why = strings.place.scoreInfoWhy;
  switch (key) {
    case 'reviews':
      return place.review_count === 0 || place.rating_avg === null
        ? why.reviewsNone
        : why.reviews(Number(place.rating_avg).toFixed(1), place.review_count);
    case 'wifi': {
      const base =
        place.download_median_mbps !== null
          ? why.wifiMeasured(Number(place.download_median_mbps), place.speed_test_count)
          : why.wifiUnmeasured;
      return place.wifi_community === 'unreliable' ? `${base} ${why.wifiUnreliable}` : base;
    }
    case 'facts':
      return why.facts;
    case 'completeness': {
      const f = why.completenessFields;
      const hasPrice = place.day_pass_price_cents !== null || place.price_level !== null || Boolean(place.web_facts?.day_pass);
      const missing: string[] = [
        place.opening_hours || place.hours ? null : f.hours,
        place.website ? null : f.website,
        place.address ? null : f.address,
        hasPrice ? null : f.price,
      ].filter((m) => m !== null);
      return why.completeness(missing);
    }
    case 'category':
      return why.category;
  }
}

/** Popup that explains how the work score of one place adds up. */
export function ScoreInfoModal({ place, visible, onClose }: { place: Place; visible: boolean; onClose: () => void }) {
  const b = place.score_breakdown;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.infoBackdrop} onPress={onClose} accessibilityLabel={strings.common.close}>
        <Pressable style={styles.infoSheet} onPress={() => undefined}>
          <View style={styles.infoHead}>
            <Text variant="heading" style={styles.infoTitle}>
              {strings.place.scoreInfoTitle}
            </Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={strings.common.close}>
              <Icon name="x" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          <ScrollView style={styles.infoScroll} contentContainerStyle={styles.infoBody}>
            <Text variant="small" tone="muted">
              {strings.place.scoreInfoIntro}
            </Text>
            {SCORE_PARTS.map(({ key, weight }) => {
              const v = Number(b?.[key] ?? 0);
              return (
                <View key={key} style={styles.infoPart}>
                  <View style={styles.infoPartHead}>
                    <Text variant="smallStrong" style={styles.infoPartLabel}>
                      {strings.place.scoreParts[key]}
                    </Text>
                    <Text variant="small" tone="muted">
                      {`${v.toFixed(1)} × ${weight}%`}
                    </Text>
                    <Text variant="smallStrong" style={styles.infoPoints}>
                      {strings.place.scoreInfoPoints((v * weight) / 100)}
                    </Text>
                  </View>
                  <View style={styles.infoBar}>
                    <View style={[styles.barFill, { width: `${Math.max(2, v * 10)}%`, backgroundColor: scoreColor(v) }]} />
                  </View>
                  <Text variant="caption" tone="muted">
                    {scorePartWhy(key, place)}
                  </Text>
                </View>
              );
            })}
            <View style={styles.infoTotal}>
              <Text variant="bodyStrong" style={styles.infoPartLabel}>
                {strings.place.scoreInfoTotal}
              </Text>
              <Text variant="bodyStrong">{`${Number(place.work_score).toFixed(2)} ${strings.place.scoreOutOf}`}</Text>
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Hard facts
// ---------------------------------------------------------------------------

interface FactLine {
  icon: IconName;
  label: string;
  value: string | null;
  tone: Tone;
  hint?: string;
  /** Shown instead of "Unknown" when there is no value. */
  empty?: string;
  onPress?: () => void;
  /** Members answer this one with a tap; `value` and `tone` then describe `fallback`. */
  vote?: { key: FactKey; options: VoteOption[]; fallback: FactValue | null };
  /** A second question answered in the same row; hidden while the first one's answer is `hideWhen`. */
  followUp?: { key: FactKey; label: string; options: VoteOption[]; fallback: FactValue | null; hideWhen: FactValue };
}

interface VoteOption {
  value: FactValue;
  label: string;
  tone: Tone;
}

function pick<T extends string>(value: T, map: Partial<Record<T, [string, Tone]>>): [string | null, Tone] {
  return map[value] ?? [null, 'unknown'];
}

/**
 * Opening hours as text: a member's answer we could not read, else the listing or website text.
 * Shown next to the structured week (holidays, notes) or instead of it.
 */
export function hoursText(place: Place, facts: FactSummary[] = []): string | null {
  const member = communityFact(facts, 'opening_hours')?.value;
  if (typeof member === 'string' && !place.hours) return member;
  return place.opening_hours ?? place.web_facts?.opening_hours?.value ?? null;
}

/** Member answers (see VenueFactsList) take precedence over imported data. */
export function hardFacts(place: Place, facts: FactSummary[] = []): FactLine[] {
  const s = strings.place;
  const wf = place.web_facts ?? {};
  const lines: FactLine[] = [];
  const community = (key: FactKey) => communityFact(facts, key);
  const coliving = place.category === 'coliving';

  if (coliving) {
    const [guest, guestTone] = pick(place.non_guest_work, { yes: [s.nonGuest_yes, 'okay'], no: [s.nonGuest_no, 'bad'] });
    lines.push({
      icon: 'key',
      label: s.nonGuestWork,
      value: guest ? (place.non_guest_note ? `${guest} · ${place.non_guest_note}` : guest) : null,
      tone: guestTone,
      empty: s.nonGuest_no,
    });
    const [season, seasonTone] = pick(place.season, { year_round: [s.season_year_round, 'neutral'], seasonal: [s.season_seasonal, 'okay'] });
    lines.push({
      icon: 'calendar',
      label: s.season,
      value: season ? (place.season_note ? `${season} · ${place.season_note}` : season) : null,
      tone: seasonTone,
    });
    if (place.min_stay) lines.push({ icon: 'moon', label: s.minStay, value: place.min_stay, tone: 'neutral' });
  }

  if (place.category === 'active' || place.category === 'hotel') {
    const active = place.category === 'active';
    const [guest, guestTone] = pick(place.non_guest_work, {
      yes: [active ? s.nonGuestActive_yes : s.nonGuestHotel_yes, 'good'],
      no: [active ? s.nonGuestActive_no : s.nonGuestHotel_no, 'bad'],
    });
    lines.push({
      icon: 'key',
      label: active ? s.nonGuestWorkActive : s.nonGuestWorkHotel,
      value: guest ? (place.non_guest_note ? `${guest} · ${place.non_guest_note}` : guest) : null,
      tone: guestTone,
    });
  }

  const vote = (
    key: FactKey,
    icon: IconName,
    label: string,
    options: VoteOption[],
    fallback: FactValue | null,
    hint?: string,
  ): FactLine => {
    const known = options.find((o) => o.value === fallback);
    return {
      icon,
      label,
      value: known?.label ?? null,
      tone: known?.tone ?? 'unknown',
      hint,
      vote: { key, options, fallback: known ? fallback : null },
    };
  };

  // Members' answer wins over what we have.
  const accessValue = effectiveAccess(place.access, facts);
  const accessTones: Record<(typeof ACCESS_VALUES)[number], Tone> = {
    open: 'good',
    registration: 'okay',
    on_request: 'okay',
    application: 'bad',
    members: 'bad',
  };
  lines.push(
    vote(
      'access',
      accessValue === 'open' ? 'unlock' : 'lock',
      s.access,
      ACCESS_VALUES.map((v) => ({ value: v, label: s.accessShort[v], tone: accessTones[v] })),
      accessValue,
      accessValue === place.access ? (place.access_note ?? undefined) : undefined,
    ),
  );

  const choice = (key: ChoiceFactKey, icon: IconName, label: string, current: string, tones: Tone[]) =>
    vote(
      key,
      icon,
      label,
      CHOICE_FACT_VALUES[key].map((v, i) => ({ value: v, label: choiceFactLabel(key, v), tone: tones[i]! })),
      effectiveChoice(key, current, facts),
    );
  const goodOkayBad: Tone[] = ['good', 'okay', 'bad'];

  lines.push(choice('power_outlets', 'battery-charging', s.power, place.power_outlets, goodOkayBad));
  lines.push(choice('calls', 'video', s.callsLabel, place.calls, goodOkayBad));
  lines.push(choice('focus', 'headphones', s.focus, place.focus, goodOkayBad));

  const dayPass = community('day_pass')?.display ?? dayPassLabel(place.day_pass_price_cents, wf.day_pass);
  if (place.category === 'coworking' || place.category === 'active' || (dayPass && !coliving)) {
    const dayNote = facts.find((f) => f.key === 'day_pass')?.note ?? (wf.day_pass ? passNote(wf.day_pass.value) : null);
    lines.push({ icon: 'tag', label: s.dayPass, value: dayPass, tone: dayPass ? 'neutral' : 'unknown', hint: dayPass ? (dayNote ?? undefined) : undefined });
  }
  for (const key of ['week_pass', 'month_pass'] as const) {
    const pass = facts.find((f) => f.key === key);
    if (pass) lines.push({ icon: 'tag', label: s.factLabels[key], value: pass.display, tone: 'neutral', hint: pass.note ?? undefined });
  }
  if (factAppliesTo('price_range', place.category)) {
    const member = community('price_range')?.value;
    const level = typeof member === 'number' ? Math.round(member) : (place.price_level ?? null);
    lines.push(
      vote(
        'price_range',
        'dollar-sign',
        s.priceLevel,
        [1, 2, 3, 4].map((n) => ({ value: n, label: formatFactValue('price_range', n, wf), tone: 'neutral' })),
        level,
      ),
    );
  } else {
    const price =
      community('price_range')?.display ??
      (place.price_level ? s.priceLevelLabel(place.price_level) : (wf.price_range?.value ?? null));
    if (price) lines.push({ icon: 'dollar-sign', label: s.priceLevel, value: price, tone: 'neutral' });
  }

  if (!coliving) {
    const memberOutdoor = community('outdoor_seating')?.value;
    const outdoorValue =
      typeof memberOutdoor === 'boolean' ? memberOutdoor : place.outdoor_seating === 'yes' ? true : place.outdoor_seating === 'no' ? false : null;
    lines.push(
      vote(
        'outdoor_seating',
        'sun',
        s.outdoorSeating,
        [
          { value: true, label: strings.common.yes, tone: 'neutral' },
          { value: false, label: strings.common.no, tone: 'neutral' },
        ],
        outdoorValue,
      ),
    );
  }

  lines.push(choice('wheelchair', 'user', s.wheelchair, place.wheelchair, goodOkayBad));
  return lines;
}

/** Speed, availability and fee; shown in the Wi-Fi section. */
export function wifiFacts(place: Place, facts: FactSummary[] = []): FactLine[] {
  const s = strings.place;
  const wf = place.web_facts ?? {};
  const lines: FactLine[] = [];

  if (place.download_median_mbps !== null) {
    const down = Number(place.download_median_mbps);
    lines.push({
      icon: 'activity',
      label: s.wifiSpeed,
      value: s.wifiMeasured(down, place.upload_median_mbps === null ? null : Number(place.upload_median_mbps), place.speed_test_count),
      tone: down >= 25 ? 'good' : down >= 10 ? 'okay' : 'bad',
    });
  } else {
    lines.push({
      icon: 'activity',
      label: s.wifiSpeed,
      value: null,
      tone: 'unknown',
      empty: s.wifiNotMeasured,
      hint: wf.advertised_mbps ? s.advertisedMbps(wf.advertised_mbps.value) : undefined,
    });
  }

  const wifiFact = communityFact(facts, 'wifi');
  if (wifiFact) {
    const [value, tone]: [string, FactLine['tone']] =
      wifiFact.value === 'unreliable' ? [s.wifi_unreliable, 'okay'] : wifiFact.value ? [s.wifi_yes, 'good'] : [s.wifi_no, 'bad'];
    lines.push({ icon: 'wifi', label: s.wifi, value, tone });
  } else {
    const [wifi, wifiTone] = pick(place.wifi, { yes: [s.wifi_yes, 'good'], no: [s.wifi_no, 'bad'] });
    lines.push({ icon: 'wifi', label: s.wifi, value: wifi ?? (wf.wifi_mentioned ? s.wifi_yes : null), tone: wifi ? wifiTone : wf.wifi_mentioned ? 'good' : 'unknown' });
  }

  const [fee, feeTone] = pick(effectiveChoice('internet_fee', place.internet_fee, facts), {
    no: [s.internetFee_no, 'good'],
    signup: [s.internetFee_signup, 'okay'],
    customers: [s.internetFee_customers, 'good'],
    yes: [s.internetFee_yes, 'okay'],
  });
  lines.push({ icon: 'credit-card', label: s.internetFee, value: fee, tone: feeTone });
  return lines;
}

/** Median of the mobile data tests on site; shown in the mobile data part of the Wi-Fi section. */
export function mobileFacts(place: Place): FactLine[] {
  const label = strings.mobile.speed;
  if (place.mobile_download_median_mbps === null) {
    return [{ icon: 'smartphone', label, value: null, tone: 'unknown', empty: strings.place.wifiNotMeasured }];
  }
  const down = Number(place.mobile_download_median_mbps);
  const up = place.mobile_upload_median_mbps === null ? null : Number(place.mobile_upload_median_mbps);
  return [
    {
      icon: 'smartphone',
      label,
      value: strings.place.wifiMeasured(down, up, place.mobile_speed_test_count),
      tone: down >= 25 ? 'good' : down >= 10 ? 'okay' : 'bad',
    },
  ];
}

export interface FactVoting {
  entries: PlaceFactEntry[];
  /** `null` removes the user's answer. Left out when the place cannot take answers. */
  onVote?: (key: FactKey, value: FactValue | null) => void;
}

/** Lines with `vote` become tap-to-answer rows when `voting` is given. */
export function FactTable({ lines: all, onHelp, voting }: { lines: FactLine[]; onHelp?: () => void; voting?: FactVoting }) {
  const shown = (l: FactLine) => Boolean(voting && l.vote) || l.value !== null || Boolean(l.hint || l.empty);
  const lines = onHelp ? all.filter(shown) : all;
  const missing = onHelp ? all.filter((l) => !shown(l)) : [];
  return (
    <View style={styles.table}>
      {lines.map((l, i) => {
        const last = i === lines.length - 1 && missing.length === 0;
        if (voting && l.vote) {
          return <VoteRow key={l.label} line={l} vote={l.vote} voting={voting} last={last} />;
        }
        const unknown = l.value === null;
        const content = (
          <>
            <View style={styles.factLabel}>
              <Icon name={l.icon} size={15} color={colors.textMuted} />
              <Text variant="small" tone="muted">
                {l.label}
              </Text>
            </View>
            <View style={styles.factValue}>
              <Text
                variant="smallStrong"
                align="right"
                style={{ color: unknown ? toneColor.unknown : l.onPress ? colors.accent : toneColor[l.tone] }}
              >
                {unknown ? (l.empty ?? strings.common.unknown) : l.value}
              </Text>
              {l.hint ? (
                <Text variant="caption" tone="faint" align="right">
                  {l.hint}
                </Text>
              ) : null}
            </View>
          </>
        );
        const rowStyle = [styles.factRow, last && styles.factRowLast];
        return l.onPress ? (
          <Pressable key={l.label} onPress={l.onPress} accessibilityRole="link" style={rowStyle}>
            {content}
          </Pressable>
        ) : (
          <View key={l.label} style={rowStyle}>
            {content}
          </View>
        );
      })}
      {missing.length > 0 ? (
        <Pressable onPress={onHelp} accessibilityRole="button" style={[styles.factRow, styles.factRowLast, styles.missing]}>
          <View style={styles.missingText}>
            <Text variant="small" tone="muted">
              {strings.place.notKnownYet(missing.map((l) => l.label).join(' · '))}
            </Text>
            <Text variant="smallStrong" tone="accent">
              {strings.place.helpFillIn}
            </Text>
          </View>
          <Icon name="chevron-right" size={16} color={colors.accent} />
        </Pressable>
      ) : null}
    </View>
  );
}

const toneSoft: Record<Tone, string> = {
  good: colors.successSoft,
  okay: colors.warningSoft,
  bad: colors.dangerSoft,
  neutral: colors.bgMuted,
  unknown: colors.bgMuted,
};

/** One fact as a row of answers: the one most members picked stands out, each shows its vote count. */
function VoteRow({
  line,
  vote,
  voting,
  last,
}: {
  line: FactLine;
  vote: NonNullable<FactLine['vote']>;
  voting: FactVoting;
  last: boolean;
}) {
  const { leadId, mineId } = voteState(voting, vote.key, vote.options, vote.fallback);
  const followUp = line.followUp;
  const hideFollowUp = followUp && (mineId ?? leadId) === voteId(followUp.hideWhen);
  return (
    <View style={[styles.voteRow, last && styles.factRowLast]}>
      <View style={styles.factLabel}>
        <Icon name={line.icon} size={15} color={colors.textMuted} />
        <Text variant="small" tone="muted">
          {line.label}
        </Text>
      </View>
      <VoteChips factKey={vote.key} label={line.label} options={vote.options} fallback={vote.fallback} voting={voting} />
      {line.hint && vote.fallback !== null && leadId === voteId(vote.fallback) ? (
        <Text variant="caption" tone="faint">
          {line.hint}
        </Text>
      ) : null}
      {followUp && !hideFollowUp ? (
        <>
          <Text variant="caption" tone="muted">
            {followUp.label}
          </Text>
          <VoteChips
            factKey={followUp.key}
            label={`${line.label} ${followUp.label}`}
            options={followUp.options}
            fallback={followUp.fallback}
            voting={voting}
          />
        </>
      ) : null}
    </View>
  );
}

function voteState(voting: FactVoting, key: FactKey, options: VoteOption[], fallback: FactValue | null) {
  const votes = factVotes(voting.entries, key);
  const leading = leadingVote(
    votes,
    options.map((o) => o.value),
    fallback,
  );
  return {
    votes,
    leadId: leading === null ? null : voteId(leading),
    mineId: votes.mine === null ? null : voteId(votes.mine),
  };
}

/** The answers to one fact as chips; a tap saves right away, tapping your answer again removes it. */
function VoteChips({
  factKey,
  label,
  options,
  fallback,
  voting,
}: {
  factKey: FactKey;
  label: string;
  options: VoteOption[];
  fallback: FactValue | null;
  voting: FactVoting;
}) {
  const { votes, leadId, mineId } = voteState(voting, factKey, options, fallback);
  return (
    <View style={styles.voteOptions}>
      {options.map((o) => {
        const id = voteId(o.value);
        const n = votes.counts.get(id) ?? 0;
        const lead = id === leadId;
        const mine = id === mineId;
        const ink = lead ? (o.tone === 'neutral' ? colors.text : toneColor[o.tone]) : mine ? colors.accent : colors.textMuted;
        return (
          <Pressable
            key={id}
            disabled={!voting.onVote}
            onPress={() => voting.onVote?.(factKey, mine ? null : o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: mine, disabled: !voting.onVote }}
            accessibilityLabel={strings.place.voteA11y(label, o.label, n, mine)}
            hitSlop={4}
            style={({ pressed }) => [
              styles.voteChip,
              lead && { backgroundColor: toneSoft[o.tone], borderColor: o.tone === 'neutral' ? colors.textMuted : ink },
              mine && !lead && { borderColor: colors.accent },
              pressed && styles.voteChipPressed,
            ]}
          >
            {mine ? <Icon name="check" size={13} color={ink} /> : null}
            <Text variant="smallStrong" style={{ color: ink }}>
              {o.label}
            </Text>
            {n > 0 ? (
              <View style={[styles.voteCount, { backgroundColor: lead || mine ? colors.surface : colors.bgMuted }]}>
                <Text variant="caption" style={[styles.voteCountText, { color: ink }]}>
                  {n}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const VOTE_ICONS: Partial<Record<FactKey, IconName>> = {
  open_24_7: 'clock',
  wifi: 'wifi',
  internet_fee: 'credit-card',
  laptops: 'monitor',
  meeting_rooms: 'users',
  phone_booths: 'phone',
  outdoor_seating: 'sun',
  price_range: 'dollar-sign',
};

/** Every fact members answer with a tap: the hard facts first, then the other chip facts of the place. */
export function voteFactLines(place: Place, entries: PlaceFactEntry[]): FactLine[] {
  const web = place.web_facts ?? {};
  const facts = summarizeFacts(web, entries);
  const lines = hardFacts(place, facts).filter((l) => l.vote);
  const covered = new Set(lines.map((l) => l.vote!.key));
  for (const key of FACT_KEYS) {
    if (covered.has(key)) continue;
    const choices = factChoices(key, web);
    if (choices.length === 0) continue;
    const summary = facts.find((f) => f.key === key) ?? null;
    if (!factAppliesTo(key, place.category) && !summary && !entries.some((e) => e.is_own && e.key === key)) continue;
    const wifiLine = key === 'internet_fee' ? lines.find((l) => l.vote?.key === 'wifi') : undefined;
    if (wifiLine) {
      wifiLine.followUp = {
        key,
        label: strings.place.internetFeeShort,
        options: choices.map((c) => ({ ...c, tone: 'neutral' })),
        fallback: voteFallback(summary),
        hideWhen: false,
      };
      continue;
    }
    lines.push({
      icon: VOTE_ICONS[key] ?? 'info',
      label: strings.place.factLabels[key],
      value: null,
      tone: 'unknown',
      vote: { key, options: choices.map((c) => ({ ...c, tone: 'neutral' })), fallback: voteFallback(summary) },
    });
  }
  return lines;
}

/**
 * All tap-to-answer facts of a place in one table, saved on every tap (see useFactVoting).
 * Used on the review form and the thank-you screen.
 */
export function FactVotePanel({ place, voting, status }: { place: Place; voting: FactVoting; status: FactVoteStatus }) {
  const lines = voteFactLines(place, voting.entries);
  const pending = lines.some((l) =>
    [l.vote?.key, l.followUp?.key].some((key) => key && factVotes(voting.entries, key).minePending),
  );
  return (
    <View style={styles.box}>
      <FactTable lines={lines} voting={voting} />
      {status === 'error' ? (
        <Text variant="caption" tone="danger">
          {strings.place.hardFactsError}
        </Text>
      ) : status === 'saving' || status === 'saved' ? (
        <View style={styles.voteStatus}>
          {status === 'saved' ? <Icon name="check" size={14} color={colors.success} /> : null}
          <Text variant="caption" style={{ color: status === 'saved' ? colors.success : colors.textMuted }}>
            {status === 'saved' ? strings.place.hardFactsSaved : strings.place.hardFactsSaving}
          </Text>
        </View>
      ) : pending ? (
        <Text variant="caption" tone="muted">
          {strings.place.hardFactsPending}
        </Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Venue facts: website + member entries, combined
// ---------------------------------------------------------------------------

function factCaption(f: FactSummary): string {
  const s = strings.place;
  const total = f.sources.length;
  if (total === 1) return f.sources[0]!.from === 'web' ? s.factFromWebsite : s.factOneEntry;
  return f.method === 'average' ? s.factAverage(f.agreeing) : s.factAgree(f.agreeing, total);
}

// ---------------------------------------------------------------------------
// Meeting rooms: availability, price per hour and details
// ---------------------------------------------------------------------------

/** Whether the meeting rooms section is worth showing: not when members say there are none. */
export function showMeetingRooms(place: Place, facts: FactSummary[]): boolean {
  if (!factAppliesTo('meeting_rooms', place.category)) return false;
  return facts.find((f) => f.key === 'meeting_rooms')?.value !== false;
}

export function MeetingRoomsCard({ facts, onHelp }: { facts: FactSummary[]; onHelp?: () => void }) {
  const s = strings.place;
  const rooms = facts.find((f) => f.key === 'meeting_rooms');
  const price = facts.find((f) => f.key === 'meeting_room_hour');
  const details = facts.find((f) => f.key === 'meeting_room_details');
  const lines: FactLine[] = [
    {
      icon: 'users',
      label: s.meetingRooms.available,
      value: rooms ? (rooms.value === true ? strings.common.yes : strings.common.no) : null,
      tone: rooms ? (rooms.value === true ? 'good' : 'bad') : 'unknown',
    },
    {
      icon: 'tag',
      label: s.meetingRooms.price,
      value: price?.display ?? null,
      tone: price ? 'neutral' : 'unknown',
      hint: price ? factCaption(price) : undefined,
    },
  ];
  // Details are free text, so they get their own block below the table once somebody wrote them.
  if (!details) lines.push({ icon: 'info', label: s.meetingRooms.details, value: null, tone: 'unknown' });
  return (
    <View style={styles.box}>
      <Text variant="caption" tone="muted">
        {s.meetingRooms.hint}
      </Text>
      <FactTable lines={lines} onHelp={onHelp} />
      {details ? (
        <View style={styles.meetingDetails}>
          <Text variant="smallStrong">{s.meetingRooms.details}</Text>
          <Text variant="small" selectable>
            {details.display}
          </Text>
          <Text variant="caption" tone="faint">
            {factCaption(details)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

interface VenueFactRow {
  key: FactKey;
  summary: FactSummary | null;
  /** Set when members answer this fact with a tap. */
  options: VoteOption[] | null;
}

function venueFactRows(
  facts: FactSummary[],
  web: WebFacts,
  category: PlaceCategory,
  voting: boolean,
  exclude?: ReadonlySet<FactKey>,
): VenueFactRow[] {
  const options = (key: FactKey): VoteOption[] | null => {
    if (!voting) return null;
    const choices = factChoices(key, web);
    return choices.length > 0 ? choices.map((c) => ({ ...c, tone: 'neutral' })) : null;
  };
  return FACT_KEYS.flatMap((key): VenueFactRow[] => {
    if (exclude?.has(key)) return [];
    const summary = facts.find((f) => f.key === key) ?? null;
    if (summary) return [{ key, summary, options: options(key) }];
    const opts = factAppliesTo(key, category) ? options(key) : null;
    return opts ? [{ key, summary: null, options: opts }] : [];
  });
}

/** The value members' chips compare against; price levels are averaged, so round them to a level. */
function voteFallback(f: FactSummary | null): FactValue | null {
  if (!f) return null;
  return f.key === 'price_range' && typeof f.value === 'number' ? Math.round(f.value) : f.value;
}

/**
 * Website and member facts, one row each. With `voting`, facts with fixed answers become chips
 * that save on tap, and such facts nobody answered yet are listed too.
 */
export function VenueFactsList({
  facts,
  web,
  category,
  pendingNote,
  voting,
  exclude,
}: {
  facts: FactSummary[];
  web: WebFacts;
  category: PlaceCategory;
  pendingNote?: string | null;
  voting?: FactVoting;
  /** Facts another section of the page already asks for. */
  exclude?: ReadonlySet<FactKey>;
}) {
  const [open, setOpen] = useState<FactKey | null>(null);
  const rows = venueFactRows(facts, web, category, Boolean(voting?.onVote), exclude);
  if (rows.length === 0) return <Text tone="muted">{strings.place.noVenueFacts}</Text>;
  return (
    <View style={styles.box}>
      <Text variant="caption" tone="muted">
        {voting?.onVote ? strings.place.venueFactsVoteHint : strings.place.venueFactsHint}
      </Text>
      {pendingNote ? (
        <Text variant="caption" tone="muted">
          {pendingNote}
        </Text>
      ) : null}
      <View style={styles.table}>
        {rows.map(({ key, summary: f, options }, i) => {
          const expanded = open === key && f !== null;
          const label = strings.place.factLabels[key];
          return (
            <View key={key} style={[styles.venueFact, i === rows.length - 1 && styles.factRowLast]}>
              <Pressable
                onPress={() => setOpen(expanded ? null : key)}
                disabled={!f}
                accessibilityRole="button"
                accessibilityState={{ expanded, disabled: !f }}
                style={[styles.venueFactHead, options && styles.venueFactHeadVote]}
              >
                <Text variant="small" tone="muted" style={styles.venueFactLabel}>
                  {label}
                </Text>
                <View style={styles.factValue}>
                  {f && !options ? (
                    <Text variant="smallStrong" align="right">
                      {f.display}
                    </Text>
                  ) : null}
                  <Text variant="caption" tone="faint" align="right">
                    {f ? factCaption(f) : strings.place.factNoAnswer}
                  </Text>
                  {f?.note ? (
                    <Text variant="caption" tone="muted" align="right">
                      {f.note}
                    </Text>
                  ) : null}
                </View>
                {f ? <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={colors.textFaint} /> : null}
              </Pressable>
              {options && voting ? (
                <View style={styles.venueFactVotes}>
                  <VoteChips factKey={key} label={label} options={options} fallback={voteFallback(f)} voting={voting} />
                </View>
              ) : null}
              {expanded ? (
                <View style={styles.sources}>
                  {f.sources.map((src) => (
                    <View key={src.id} style={styles.source}>
                      <View style={styles.sourceHead}>
                        <Icon name={src.from === 'web' ? 'globe' : 'user'} size={13} color={colors.textMuted} />
                        <Text variant="small" style={styles.sourceName}>
                          {src.from === 'web'
                            ? strings.place.factSourceWebsite
                            : `${src.author ?? strings.place.factAuthorHidden}${src.isOwn ? ' (you)' : ''}`}
                        </Text>
                        <Text variant="smallStrong">{formatFactValue(f.key, src.value, web)}</Text>
                      </View>
                      {passNote(src.value) ? (
                        <Text variant="small" tone="muted" style={styles.sourceMeta}>
                          {passNote(src.value)}
                        </Text>
                      ) : null}
                      {src.at ? (
                        <Text variant="caption" tone="faint" style={styles.sourceMeta}>
                          {formatDate(src.at)}
                        </Text>
                      ) : null}
                      {src.url ? (
                        <Pressable onPress={() => void Linking.openURL(src.url!)} accessibilityRole="link" style={styles.sourceMeta}>
                          <Text variant="caption" tone="accent">
                            {strings.place.sourceLabel}: {hostFromUrl(src.url)}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Offers
// ---------------------------------------------------------------------------

async function copyText(text: string): Promise<boolean> {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (Platform.OS !== 'web' || !nav?.clipboard) return false;
  try {
    await nav.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function OfferCard({ offer, onDelete }: { offer: PlaceOffer; onDelete?: () => void }) {
  const c = strings.costs;
  const [copied, setCopied] = useState(false);
  const referral = offer.kind === 'referral';
  return (
    <View style={styles.offer}>
      <View style={styles.offerHead}>
        <Badge
          label={referral ? c.kindReferral : c.kindDeal}
          tone={referral ? 'plus' : 'success'}
          icon={referral ? 'users' : 'tag'}
        />
        {offer.expires_on ? (
          <Text variant="caption" tone="muted">
            {c.validUntil(formatDate(offer.expires_on))}
          </Text>
        ) : null}
        <View style={styles.flex} />
        {onDelete ? (
          <Pressable onPress={onDelete} accessibilityRole="button" accessibilityLabel={c.deleteOffer} hitSlop={8}>
            <Icon name="trash-2" size={15} color={colors.textMuted} />
          </Pressable>
        ) : null}
        {!offer.is_own ? <ReportButton type="offer" id={offer.id} /> : null}
      </View>
      <Text variant="bodyStrong">{offer.title}</Text>
      {referral ? (
        <Text variant="caption" tone="muted">
          {c.referralDisclosure(offer.author_name, offer.is_own)}
        </Text>
      ) : null}
      {offer.details ? (
        <Text variant="small" tone="muted">
          {offer.details}
        </Text>
      ) : null}
      {offer.code ? (
        <Pressable
          onPress={async () => {
            if (await copyText(offer.code!)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }
          }}
          accessibilityRole="button"
          accessibilityLabel={c.copyCode}
          style={styles.code}
        >
          <Text variant="caption" tone="muted">
            {c.code}
          </Text>
          <Text variant="smallStrong" selectable style={styles.codeText}>
            {offer.code}
          </Text>
          {Platform.OS === 'web' ? (
            <Text variant="caption" tone={copied ? 'success' : 'accent'}>
              {copied ? c.codeCopied : c.copyCode}
            </Text>
          ) : null}
        </Pressable>
      ) : null}
      {offer.url ? (
        <ExternalLink url={offer.url} label={`${c.openLink} · ${hostFromUrl(offer.url)}`} />
      ) : null}
      {offer.author_name ? (
        <Text variant="caption" tone="faint">
          {`${c.sharedBy(offer.author_name)}${offer.is_own ? ' (you)' : ''} · ${formatDate(offer.created_at)}`}
        </Text>
      ) : null}
      {offer.is_own && offer.status === 'pending' ? (
        <Text variant="caption" tone="muted">
          {strings.account.underReview}
        </Text>
      ) : null}
    </View>
  );
}

export function OfferList({
  offers,
  onDelete,
  canDelete,
}: {
  offers: PlaceOffer[];
  onDelete?: (offer: PlaceOffer) => void;
  canDelete?: (offer: PlaceOffer) => boolean;
}) {
  return (
    <View style={styles.box}>
      <Text variant="caption" tone="muted">
        {strings.costs.offersHint}
      </Text>
      {offers.map((o) => (
        <OfferCard key={o.id} offer={o} onDelete={onDelete && canDelete?.(o) ? () => onDelete(o) : undefined} />
      ))}
    </View>
  );
}

const GALLERY_LABELS: Record<MenuKind, { hint: string; open: string; delete: string }> = {
  menu: { hint: strings.costs.menuHint, open: strings.costs.openMenu, delete: strings.costs.deleteMenu },
  hours: { hint: strings.place.hoursPhotosHint, open: strings.place.openHoursPhoto, delete: strings.place.deleteHoursPhoto },
};

export function MenuGallery({
  menus,
  kind = 'menu',
  showHint = true,
  onDelete,
  canDelete,
}: {
  menus: PlaceMenu[];
  kind?: MenuKind;
  showHint?: boolean;
  onDelete?: (menu: PlaceMenu) => void;
  canDelete?: (menu: PlaceMenu) => boolean;
}) {
  const c = strings.costs;
  const labels = GALLERY_LABELS[kind];
  const [open, setOpen] = useState<PlaceMenu | null>(null);
  return (
    <View style={styles.box}>
      {showHint ? (
        <Text variant="caption" tone="muted">
          {labels.hint}
        </Text>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.menuRow}>
        {menus.map((m) => (
          <View key={m.id} style={styles.menuItem}>
            <Pressable onPress={() => setOpen(m)} accessibilityRole="imagebutton" accessibilityLabel={labels.open}>
              <Image source={{ uri: menuUrl(m.path) }} style={styles.menuThumb} contentFit="cover" transition={150} />
            </Pressable>
            <View style={styles.menuMeta}>
              <View style={styles.flex}>
                <Text variant="caption" tone="muted">
                  {formatDate(m.created_at)}
                </Text>
                {m.author_name ? (
                  <Text variant="caption" tone="faint" numberOfLines={1}>
                    {`${c.menuBy(m.author_name)}${m.is_own ? ' (you)' : ''}`}
                  </Text>
                ) : null}
                {m.is_own && m.status === 'pending' ? (
                  <Text variant="caption" tone="muted">
                    {strings.account.underReview}
                  </Text>
                ) : null}
              </View>
              {onDelete && canDelete?.(m) ? (
                <Pressable onPress={() => onDelete(m)} accessibilityRole="button" accessibilityLabel={labels.delete} hitSlop={8}>
                  <Icon name="trash-2" size={14} color={colors.textMuted} />
                </Pressable>
              ) : null}
              {!m.is_own ? <ReportButton type="menu" id={m.id} /> : null}
            </View>
          </View>
        ))}
      </ScrollView>
      <ImageViewer uri={open ? menuUrl(open.path) : null} onClose={() => setOpen(null)} />
    </View>
  );
}

const PRICES_COLLAPSED = 8;

/** Prices from all read menu photos, grouped by menu section; the newest photo wins for repeated items. */
export function MenuPriceList({ reads }: { reads: MenuPrices[] }) {
  const [expanded, setExpanded] = useState(false);
  const c = strings.costs;
  const seen = new Set<string>();
  const rows: (MenuPriceItem & { currency: string })[] = [];
  for (const r of reads) {
    for (const item of r.items) {
      const key = `${item.section ?? ''}|${item.name}|${item.note ?? ''}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ ...item, currency: r.currency });
    }
  }
  if (rows.length === 0) return null;
  const shown = expanded ? rows : rows.slice(0, PRICES_COLLAPSED);
  const sections: { title: string; items: typeof rows }[] = [];
  for (const row of shown) {
    const title = row.section ?? c.pricesOther;
    const last = sections.find((s) => s.title === title);
    if (last) last.items.push(row);
    else sections.push({ title, items: [row] });
  }
  return (
    <View style={styles.box}>
      <Text variant="caption" tone="muted">
        {c.pricesHint}
      </Text>
      {sections.map((s) => (
        <View key={s.title} style={styles.priceSection}>
          {sections.length > 1 || s.title !== c.pricesOther ? <Text variant="smallStrong">{s.title}</Text> : null}
          {s.items.map((item, i) => (
            <View key={`${item.name}-${item.note ?? ''}-${i}`} style={styles.priceRow}>
              <Text variant="small" style={styles.priceName}>
                {item.note ? `${item.name} · ${item.note}` : item.name}
              </Text>
              <Text variant="small">{formatMoney(item.price, item.currency)}</Text>
            </View>
          ))}
        </View>
      ))}
      {rows.length > PRICES_COLLAPSED ? (
        <Pressable onPress={() => setExpanded(!expanded)} accessibilityRole="button" hitSlop={6}>
          <Text variant="smallStrong" tone="accent">
            {expanded ? c.pricesShowLess : c.pricesShowAll(rows.length)}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Wi-Fi notes (members only)
// ---------------------------------------------------------------------------

export function WifiNoteList({
  notes,
  showHint = true,
  onDelete,
  canDelete,
}: {
  notes: PlaceWifiNote[];
  showHint?: boolean;
  onDelete?: (note: PlaceWifiNote) => void;
  canDelete?: (note: PlaceWifiNote) => boolean;
}) {
  const w = strings.wifi;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <View style={styles.box}>
      {showHint ? (
        <Text variant="caption" tone="muted">
          {w.notesHint}
        </Text>
      ) : null}
      {notes.map((n) => (
        <View key={n.id} style={styles.offer}>
          <View style={styles.offerHead}>
            <Icon name="user" size={13} color={colors.textMuted} />
            <Text variant="caption" tone="muted" style={styles.flex} numberOfLines={1}>
              {`${n.author_name ?? strings.place.factAuthorHidden}${n.is_own ? ' (you)' : ''} · ${formatDate(n.created_at)}`}
            </Text>
            {onDelete && canDelete?.(n) ? (
              <Pressable onPress={() => onDelete(n)} accessibilityRole="button" accessibilityLabel={w.deleteNote} hitSlop={8}>
                <Icon name="trash-2" size={15} color={colors.textMuted} />
              </Pressable>
            ) : null}
            {!n.is_own ? <ReportButton type="wifi_note" id={n.id} /> : null}
          </View>
          {n.body ? (
            <Text variant="small" selectable>
              {n.body}
            </Text>
          ) : null}
          {n.photo_url ? (
            <Pressable onPress={() => setOpen(n.photo_url)} accessibilityRole="imagebutton" accessibilityLabel={w.openPhoto}>
              <Image source={{ uri: n.photo_url }} style={styles.wifiThumb} contentFit="cover" transition={150} />
            </Pressable>
          ) : null}
        </View>
      ))}
      <ImageViewer uri={open} onClose={() => setOpen(null)} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Detail ratings (members only)
// ---------------------------------------------------------------------------

export function DetailRatings({ stats }: { stats: PlaceRatingStats }) {
  const p = strings.place.detailParts;
  const rows = [
    { label: p.wifi, v: stats.wifi_avg },
    { label: p.power, v: stats.power_avg },
    { label: p.quiet, v: stats.quiet_avg },
    { label: p.comfort, v: stats.comfort_avg },
    { label: p.value, v: stats.value_avg },
    { label: p.staff, v: stats.staff_avg },
    { label: p.welcome, v: stats.welcome_avg },
  ];
  return (
    <RatingBars rows={rows}>
      {stats.calls_answers > 0 ? (
        <Text variant="small" tone="muted">
          {strings.place.callsOkShare(Math.round((stats.calls_ok_count / stats.calls_answers) * 100), stats.calls_answers)}
        </Text>
      ) : null}
    </RatingBars>
  );
}

/** One bar per detail rating (1–5); `v` is null when nobody rated it. */
export function RatingBars({ rows, children }: { rows: { label: string; v: number | null }[]; children?: ReactNode }) {
  return (
    <View style={styles.box}>
      {rows.map((r) => (
        <View key={r.label} style={styles.barRow}>
          <Text variant="small" style={styles.barLabel}>
            {r.label}
          </Text>
          <View style={styles.barTrack}>
            {r.v !== null ? (
              <View style={[styles.barFill, { width: `${(Number(r.v) / 5) * 100}%`, backgroundColor: scoreColor(Number(r.v) * 2) }]} />
            ) : null}
          </View>
          <Text variant="smallStrong" style={styles.barValue} tone={r.v === null ? 'faint' : 'default'}>
            {r.v === null ? '–' : Number(r.v).toFixed(1)}
          </Text>
        </View>
      ))}
      {children}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Star distribution (public: star ratings are visible to everyone)
// ---------------------------------------------------------------------------

export function RatingDistribution({ reviews, avg }: { reviews: Pick<PlaceReview, 'rating'>[]; avg: number | null }) {
  const counts = [5, 4, 3, 2, 1].map((star) => ({ star, n: reviews.filter((r) => r.rating === star).length }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  return (
    <View style={styles.distribution}>
      <View style={styles.distributionAvg}>
        <Text variant="display">{avg !== null ? Number(avg).toFixed(1) : '–'}</Text>
        <Stars value={Math.round(Number(avg ?? 0))} size={14} />
        <Text variant="caption" tone="muted">
          {strings.place.reviewCount(reviews.length)}
        </Text>
      </View>
      <View style={styles.distributionBars}>
        {counts.map((c) => (
          <View key={c.star} style={styles.barRow}>
            <Text variant="caption" tone="muted" style={styles.starLabel}>
              {c.star}
            </Text>
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${(c.n / max) * 100}%`, backgroundColor: colors.star }]} />
            </View>
            <Text variant="caption" tone="muted" style={styles.starCount}>
              {c.n}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Speed test history (members only)
// ---------------------------------------------------------------------------

export function SpeedTestHistory({
  tests,
  onDelete,
  canDelete,
}: {
  tests: SpeedTest[];
  onDelete?: (test: SpeedTest) => void;
  canDelete?: (test: SpeedTest) => boolean;
}) {
  return (
    <View style={styles.table}>
      {tests.map((t, i) => (
        <View key={t.id} style={[styles.testRow, i === tests.length - 1 && styles.factRowLast]}>
          <View style={styles.testMain}>
            <View style={styles.testWho}>
              <View style={styles.testWhoIcon}>
                <Icon name={t.on_site ? 'map-pin' : 'help-circle'} size={14} color={t.on_site ? colors.success : colors.textFaint} />
              </View>
              <View style={styles.testWhoText}>
                <Text variant="small">
                  {t.author_name ?? 'Cosurfer'}
                  {t.is_own ? ' (you)' : ''}
                </Text>
                <Text variant="caption" tone="faint">
                  {formatDate(t.created_at)} · {t.on_site ? strings.place.onSite : strings.place.notOnSite}
                  {t.carrier ? ` · ${strings.mobile.carrier(t.carrier)}` : ''}
                </Text>
              </View>
            </View>
            <View style={styles.testMetrics}>
              <Text variant="smallStrong" align="right" numberOfLines={1} style={styles.testMetric}>
                ↓ {formatMbps(Number(t.download_mbps))}
              </Text>
              {t.upload_mbps !== null ? (
                <Text variant="caption" tone="muted" align="right" numberOfLines={1} style={styles.testMetric}>
                  ↑ {formatMbps(Number(t.upload_mbps))}
                </Text>
              ) : null}
              {t.ping_ms !== null ? (
                <Text variant="caption" tone="muted" align="right" numberOfLines={1} style={styles.testMetric}>
                  {t.ping_ms} ms
                </Text>
              ) : null}
            </View>
            {onDelete && canDelete?.(t) ? (
              <Pressable
                onPress={() => onDelete(t)}
                accessibilityRole="button"
                accessibilityLabel={strings.place.deleteSpeedTest}
                hitSlop={8}
                style={styles.testDelete}
              >
                <Icon name="trash-2" size={15} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
          {t.note ? (
            <View style={styles.testNote}>
              <Icon name="message-square" size={13} color={colors.textMuted} />
              <Text variant="small" tone="muted" style={styles.flex} selectable>
                {t.note}
              </Text>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: spacing.md,
  },
  priceSection: {
    gap: spacing.xs,
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  priceName: {
    flexShrink: 1,
  },
  voteStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  barLabel: {
    width: 130,
  },
  barTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.bgMuted,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  barValue: {
    width: 32,
    textAlign: 'right',
  },
  infoBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  infoSheet: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '90%',
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    gap: spacing.md,
  },
  infoHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  infoTitle: {
    flex: 1,
  },
  infoScroll: {
    flexGrow: 0,
  },
  infoBody: {
    gap: spacing.lg,
  },
  infoPart: {
    gap: 6,
  },
  infoPartHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  infoPartLabel: {
    flex: 1,
  },
  infoBar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.bgMuted,
    overflow: 'hidden',
  },
  infoPoints: {
    minWidth: 48,
    textAlign: 'right',
  },
  infoTotal: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  table: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  factRowLast: {
    borderBottomWidth: 0,
  },
  voteRow: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  voteOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  voteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  voteChipPressed: {
    opacity: 0.7,
  },
  voteCount: {
    minWidth: 20,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    alignItems: 'center',
  },
  voteCountText: {
    fontWeight: '700',
  },
  testRow: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  testMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  testWho: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  testWhoIcon: {
    marginTop: 3,
  },
  testWhoText: {
    flex: 1,
    minWidth: 0,
  },
  testMetrics: {
    flexShrink: 0,
    alignItems: 'flex-end',
    gap: 2,
  },
  testMetric: {
    flexShrink: 0,
  },
  testDelete: {
    flexShrink: 0,
  },
  testNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingLeft: 22,
  },
  factLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 0,
  },
  factValue: {
    flex: 1,
    alignItems: 'flex-end',
  },
  missing: {
    justifyContent: 'flex-start',
  },
  missingText: {
    flex: 1,
    gap: 2,
  },
  venueFact: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  venueFactHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  venueFactHeadVote: {
    paddingBottom: spacing.sm,
  },
  venueFactVotes: {
    paddingBottom: spacing.md,
  },
  meetingDetails: {
    gap: 4,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgSubtle,
  },
  venueFactLabel: {
    flexShrink: 0,
  },
  sources: {
    gap: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgSubtle,
  },
  source: {
    gap: 2,
  },
  sourceHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sourceName: {
    flex: 1,
  },
  sourceMeta: {
    marginLeft: 21,
  },
  flex: {
    flex: 1,
  },
  offer: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  offerHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  code: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.bgSubtle,
  },
  codeText: {
    letterSpacing: 0.5,
  },
  menuRow: {
    gap: spacing.md,
  },
  menuItem: {
    width: 132,
    gap: spacing.xs,
  },
  menuThumb: {
    width: 132,
    height: 176,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgMuted,
  },
  wifiThumb: {
    width: 160,
    height: 160,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgMuted,
  },
  menuMeta: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  distribution: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xl,
  },
  distributionAvg: {
    alignItems: 'center',
    gap: 2,
  },
  distributionBars: {
    flex: 1,
    gap: 4,
  },
  starLabel: {
    width: 10,
  },
  starCount: {
    width: 24,
    textAlign: 'right',
  },
});

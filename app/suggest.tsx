import * as Location from 'expo-location';
import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';

import { CitySearch } from '@/components/CitySearch';
import { WeeklyHoursEditor } from '@/components/hours';
import { PinPickerMap } from '@/components/place/PinPickerMap';
import { Button, Chip, Icon, Input, Notice, Screen, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { reverseGeocodeAddress } from '@/lib/citySearch';
import { hasNonGuestAccess } from '@/lib/categories';
import { isSupabaseConfigured } from '@/lib/env';
import { normalizeWebsite } from '@/lib/format';
import { clearSuggestionDraft, loadSuggestionDraft, saveSuggestionDraft, signUpHref, type SuggestionDraft } from '@/lib/funnel';
import { distanceKm } from '@/lib/geo';
import { placeHref, withFrom } from '@/lib/mapReturn';
import { defaultPreset, normalizeWeek, presetHours, weekError } from '@/lib/hours';
import {
  MAX_MENU_PHOTOS_PER_UPLOAD,
  MAX_SUGGESTION_PHOTOS,
  SUGGESTION_PHOTOS_GOAL,
  pickImages,
  releasePickedImage,
  takePhoto,
  uploadPlaceMenu,
  uploadPlacePhoto,
  uploadSuggestionMenu,
  uploadSuggestionPhoto,
} from '@/lib/photoUpload';
import { MAX_SCREENSHOTS, type PlaceReading } from '@/lib/placeScreenshot';
import { createSuggestion, findCityByNameAndCountry, getActiveCities, nearestCityForPoint } from '@/lib/queries';
import { readPlaceScreenshots } from '@/lib/readPlaceScreenshot';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { CitySearchResult, LatLng, PlaceCategory, SuggestionDetails } from '@/lib/types';

type Step = 'details' | 'account';
type LocationMode = 'gps' | 'address';
type Position = NonNullable<SuggestionDraft['position']>;

// Pinning a venue needs a fresh, precise fix. On web, expo-location spreads these over the browser
// defaults, which would otherwise return the first fix of the page (`maximumAge: Infinity`).
const POSITION_OPTIONS: Location.LocationOptions & PositionOptions = {
  accuracy: Location.Accuracy.High,
  maximumAge: 0,
  timeout: 20000,
};
const LOW_ACCURACY_M = 100;
/** Below this many photos the form asks again, right above the submit button. */
const FEW_PHOTOS = 3;
// Confirming the map without really dragging it keeps the GPS fix and its accuracy.
const PIN_MOVE_MIN_M = 2;

const o = strings.owner.options;
const p = strings.place;
const ACCESS_OPTIONS = (['open', 'registration', 'on_request', 'application', 'members'] as const).map((a) => [a, strings.owner.accessOptions[a]!] as const);
const WIFI_OPTIONS = [['yes', p.wifi_yes], ['no', p.wifi_no]] as const;
const INTERNET_FEE_OPTIONS = [['no', p.internetFee_no], ['signup', p.internetFee_signup], ['customers', p.internetFee_customers], ['yes', p.internetFee_yes]] as const;
const POWER_OPTIONS = [['plenty', p.power_plenty], ['some', p.power_some], ['none', p.power_none]] as const;
const FOCUS_OPTIONS = [['great', p.focus_great], ['okay', p.focus_okay], ['poor', p.focus_poor]] as const;
const CALLS_OPTIONS = [['yes', p.calls_yes], ['limited', p.calls_limited], ['no', p.calls_no]] as const;
const YES_NO_OPTIONS = [['yes', o.yes!], ['no', o.no!]] as const;
const WHEELCHAIR_OPTIONS = [['yes', o.yes!], ['limited', o.limited!], ['no', o.no!]] as const;
const SEASON_OPTIONS = [['year_round', o.year_round!], ['seasonal', o.seasonal!]] as const;
const PRICE_LEVEL_OPTIONS = ([1, 2, 3] as const).map((n) => [n, p.priceLevelLabel(n)] as const);

/** Details as stored with the suggestion: trimmed, and without fields that do not apply to the category. */
function detailsPayload(details: SuggestionDetails, dayPassCents: number | null, category: PlaceCategory): SuggestionDetails {
  const out: SuggestionDetails = { ...details };
  for (const key of Object.keys(out) as (keyof SuggestionDetails)[]) {
    const v = out[key];
    if (typeof v === 'string' && !v.trim()) delete out[key];
    else if (typeof v === 'string') (out as Record<string, unknown>)[key] = v.trim();
  }
  if (out.hours) out.hours = normalizeWeek(out.hours);
  if (dayPassCents !== null) out.day_pass_price_cents = dayPassCents;
  if (!hasNonGuestAccess(category)) {
    delete out.non_guest_work;
    delete out.non_guest_note;
  }
  if (category !== 'coliving') {
    delete out.season;
    delete out.season_note;
    delete out.min_stay;
  }
  return out;
}

function parseDayPass(text: string): number | null | 'invalid' {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 1000 ? Math.round(n * 100) : 'invalid';
}

export default function SuggestRoute() {
  const { city, name, from } = useLocalSearchParams<{ city?: string; name?: string; from?: string }>();
  return <SuggestScreen presetCitySlug={city ?? null} presetName={name?.trim().slice(0, 120) || null} from={from ?? null} />;
}

function SuggestScreen({ presetCitySlug, presetName, from }: { presetCitySlug: string | null; presetName: string | null; from: string | null }) {
  const router = useRouter();
  const { user, ready, isAdmin, isLocalGuide } = useAuth();
  const publishesDirectly = isAdmin || isLocalGuide;
  const cities = useQuery('active-cities', getActiveCities);
  const [hydrated, setHydrated] = useState(false);
  const [step, setStep] = useState<Step>('details');
  const [awaitingAccount, setAwaitingAccount] = useState(false);
  const [pickedCity, setCity] = useState<SuggestionDraft['city']>(null);
  const [cityCleared, setCityCleared] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('cafe');
  const [address, setAddress] = useState('');
  const [website, setWebsite] = useState('');
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<LocationMode>('gps');
  const [position, setPosition] = useState<Position | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [noCityNearby, setNoCityNearby] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [menus, setMenus] = useState<string[]>([]);
  const [menuBusy, setMenuBusy] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [hoursPhotos, setHoursPhotos] = useState<string[]>([]);
  const [hoursPhotoBusy, setHoursPhotoBusy] = useState(false);
  const [hoursPhotoError, setHoursPhotoError] = useState<string | null>(null);
  const [screenshotBusy, setScreenshotBusy] = useState(false);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const [screenshotFilled, setScreenshotFilled] = useState<string[] | null>(null);
  const [details, setDetails] = useState<SuggestionDetails>({});
  const [dayPass, setDayPass] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [failedPhotos, setFailedPhotos] = useState(0);
  const [failedMenus, setFailedMenus] = useState(0);
  const [failedHoursPhotos, setFailedHoursPhotos] = useState(0);
  const [publishedSlug, setPublishedSlug] = useState<string | null>(null);
  const autoSending = useRef(false);
  const autoLocated = useRef(false);
  // The last address filled in from the pin: replaced when the pin moves, kept once the visitor edits it.
  const autoAddress = useRef<string | null>(null);
  const [addressFromPin, setAddressFromPin] = useState(false);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  useEffect(() => {
    let active = true;
    loadSuggestionDraft().then((draft) => {
      if (!active) return;
      if (draft) {
        setCity(draft.city ?? null);
        setName(draft.name);
        setCategory(draft.category);
        setAddress(draft.address);
        setWebsite(draft.website);
        setNotes(draft.notes);
        setMode(draft.locationMode ?? 'gps');
        setPosition(draft.position ?? null);
        setPhotos(draft.photos ?? []);
        setMenus(draft.menus ?? []);
        setHoursPhotos(draft.hoursPhotos ?? []);
        setDetails(draft.details ?? {});
        setDayPass(draft.dayPass ?? '');
        setAwaitingAccount(draft.awaitingAccount);
        if (draft.awaitingAccount) setStep('account');
      }
      // A search that found nothing (?name=...) starts a fresh suggestion unless one is already being written.
      if (presetName && !draft?.name.trim()) setName(presetName);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [presetName]);

  // Coming from a city page (?city=slug) preselects that city unless the draft already has one
  // or the visitor cleared it.
  const presetCity = presetCitySlug ? cities.data?.find((c) => c.slug === presetCitySlug) : undefined;
  const city = useMemo<SuggestionDraft['city']>(() => {
    if (pickedCity) return pickedCity;
    if (!presetCity || cityCleared) return null;
    return { id: presetCity.id, label: `${presetCity.name}, ${presetCity.country_name}` };
  }, [pickedCity, presetCity, cityCleared]);

  const changeCity = () => {
    setCity(null);
    setCityCleared(true);
  };

  useEffect(() => {
    if (!hydrated || sent) return;
    saveSuggestionDraft({ city, name, category, address, website, notes, locationMode: mode, position, photos, menus, hoursPhotos, details, dayPass, awaitingAccount });
  }, [hydrated, sent, city, name, category, address, website, notes, mode, position, photos, menus, hoursPhotos, details, dayPass, awaitingAccount]);

  const setDetail = <K extends keyof SuggestionDetails>(key: K, value: SuggestionDetails[K] | undefined) =>
    setDetails((d) => {
      const next = { ...d };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });

  const locate = useCallback(async () => {
    setLocating(true);
    setLocationError(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setLocationError(strings.explore.locationDenied);
        return;
      }
      const pos = await Location.getCurrentPositionAsync(POSITION_OPTIONS);
      const next = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null };
      setPosition(next);
      const nearest = isSupabaseConfigured ? await nearestCityForPoint(next.lat, next.lng).catch(() => null) : null;
      setNoCityNearby(!nearest);
      if (nearest) {
        setCity(nearest);
      } else {
        setCity(null);
        setCityCleared(true);
      }
    } catch {
      setLocationError(strings.explore.locationUnavailable);
    } finally {
      setLocating(false);
    }
  }, []);

  // Suggest the street address at the pin (GPS fix or hand-placed), unless the visitor typed their own.
  const pinLat = mode === 'gps' ? position?.lat : undefined;
  const pinLng = mode === 'gps' ? position?.lng : undefined;
  useEffect(() => {
    if (pinLat === undefined || pinLng === undefined) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      reverseGeocodeAddress(pinLat, pinLng, controller.signal)
        .then((found) => {
          if (!found) return;
          setAddress((current) => {
            const untouched = !current.trim() || current === autoAddress.current;
            if (!untouched) return current;
            autoAddress.current = found;
            setAddressFromPin(true);
            return found;
          });
        })
        .catch(() => undefined);
    }, 600);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [pinLat, pinLng]);

  const editAddress = (value: string) => {
    setAddress(value);
    setAddressFromPin(Boolean(autoAddress.current) && value === autoAddress.current);
  };

  // Locate right away when the visitor already allowed it, so on site only the name is left to type.
  useEffect(() => {
    if (!hydrated || mode !== 'gps' || position || autoLocated.current) return;
    autoLocated.current = true;
    Location.getForegroundPermissionsAsync()
      .then((perm) => {
        if (perm.status === 'granted') locate();
      })
      .catch(() => undefined);
  }, [hydrated, mode, position, locate]);

  const pickOtherCity = async (r: CitySearchResult) => {
    const label = `${r.name}, ${r.countryName}`;
    const existing = await findCityByNameAndCountry(r.name, r.countryCode).catch(() => null);
    setCity({ id: existing?.id ?? null, label });
  };

  const addPhotos = async (source: 'camera' | 'library') => {
    setPhotoError(null);
    try {
      if (source === 'camera') {
        const uri = await takePhoto();
        if (uri) setPhotos((p) => [...p, uri].slice(0, MAX_SUGGESTION_PHOTOS));
        return;
      }
      const { uris, skipped } = await pickImages(MAX_SUGGESTION_PHOTOS - photos.length, () => setPhotoBusy(true));
      setPhotos((p) => [...p, ...uris].slice(0, MAX_SUGGESTION_PHOTOS));
      if (skipped > 0) setPhotoError(strings.suggest.photosSkipped(MAX_SUGGESTION_PHOTOS, skipped));
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setPhotoBusy(false);
    }
  };

  const addMenus = async () => {
    setMenuError(null);
    try {
      const { uris } = await pickImages(MAX_MENU_PHOTOS_PER_UPLOAD - menus.length, () => setMenuBusy(true));
      setMenus((m) => [...m, ...uris].slice(0, MAX_MENU_PHOTOS_PER_UPLOAD));
    } catch (e) {
      setMenuError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setMenuBusy(false);
    }
  };

  const addHoursPhotos = async () => {
    setHoursPhotoError(null);
    try {
      const { uris } = await pickImages(MAX_MENU_PHOTOS_PER_UPLOAD - hoursPhotos.length, () => setHoursPhotoBusy(true));
      setHoursPhotos((h) => [...h, ...uris].slice(0, MAX_MENU_PHOTOS_PER_UPLOAD));
    } catch (e) {
      setHoursPhotoError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setHoursPhotoBusy(false);
    }
  };

  /** Fills in what the screenshots show without overwriting anything the visitor entered; returns the fields filled. */
  const applyReading = async (r: PlaceReading): Promise<string[]> => {
    const s = strings.suggest;
    const filled: string[] = [];
    if (r.name && !name.trim()) {
      setName(r.name);
      filled.push(s.name);
    }
    if (r.category && r.category !== category) {
      setCategory(r.category);
      filled.push(s.category);
    }
    // Someone working from screenshots is usually not at the place, so the address locates it.
    const byAddress = mode === 'address' || !position;
    if (byAddress && mode !== 'address') setMode('address');
    if (r.address && (!address.trim() || addressFromPin)) {
      autoAddress.current = null;
      setAddressFromPin(false);
      setAddress(r.address);
      filled.push(s.address);
    }
    if (byAddress && !city && r.city) {
      const existing = r.countryCode && isSupabaseConfigured ? await findCityByNameAndCountry(r.city, r.countryCode).catch(() => null) : null;
      setCity({ id: existing?.id ?? null, label: [r.city, r.country].filter(Boolean).join(', ') });
      filled.push(s.city);
    }
    if (r.website && !website.trim()) {
      setWebsite(r.website);
      filled.push(s.website);
    }
    const fill = <K extends keyof SuggestionDetails>(key: K, value: SuggestionDetails[K] | undefined, label: string) => {
      if (value === undefined || details[key] !== undefined) return;
      setDetail(key, value);
      filled.push(label);
    };
    fill('phone', r.phone, s.phone);
    fill('name_local', r.nameLocal, s.nameLocal);
    fill('hours', r.hours, s.sectionHours);
    fill('price_level', r.priceLevel, s.priceLevel);
    fill('wheelchair', r.wheelchair, s.wheelchair);
    fill('outdoor_seating', r.outdoorSeating, s.outdoorSeating);
    return filled;
  };

  const fillFromScreenshots = async () => {
    setScreenshotError(null);
    setScreenshotFilled(null);
    let uris: string[] = [];
    try {
      ({ uris } = await pickImages(MAX_SCREENSHOTS, () => setScreenshotBusy(true)));
      if (uris.length === 0) return;
      setScreenshotBusy(true);
      const place = await readPlaceScreenshots(uris);
      if (!place) {
        setScreenshotError(strings.suggest.screenshotNothing);
        return;
      }
      setScreenshotFilled(await applyReading(place));
    } catch (e) {
      setScreenshotError(e instanceof Error ? e.message : strings.suggest.screenshotFailed);
    } finally {
      for (const uri of uris) releasePickedImage(uri);
      setScreenshotBusy(false);
    }
  };

  const validate = (): boolean => {
    if (name.trim().length < 2) {
      setError(`${strings.suggest.name}: ${strings.common.notProvided}`);
      return false;
    }
    if (!city || city.label.trim().length < 2) {
      setError(mode === 'gps' && !position ? strings.suggest.locate : strings.waitlist.missingCity);
      return false;
    }
    if (parseDayPass(dayPass) === 'invalid') {
      setError(strings.suggest.invalidDayPass);
      return false;
    }
    const badHours = details.hours ? weekError(normalizeWeek(details.hours)) : null;
    if (badHours) {
      const e = strings.hours.editor;
      setError(e.invalidDay(strings.hours.dayLong[badHours.day], e.errors[badHours.error] ?? ''));
      return false;
    }
    setError(null);
    return true;
  };

  const send = useCallback(async () => {
    if (!user) return;
    setBusy(true);
    setError(null);
    const dayPassCents = parseDayPass(dayPass);
    try {
      const result = await createSuggestion({
        userId: user.id,
        cityId: city?.id ?? null,
        cityText: city?.id ? null : (city?.label.trim() ?? null),
        name,
        category,
        address: address.trim() || null,
        website: normalizeWebsite(website),
        notes: notes.trim() || null,
        position: mode === 'gps' ? position : null,
        details: detailsPayload(details, dayPassCents === 'invalid' ? null : dayPassCents, category),
      });
      let failed = 0;
      let menusFailed = 0;
      const rightsAcceptedAt = new Date().toISOString();
      for (const [i, uri] of photos.entries()) {
        setProgress(strings.suggest.uploadingPhotos(i + 1, photos.length));
        try {
          if (result.placeId) await uploadPlacePhoto(result.placeId, uri, 1000 + i, { userId: user.id, rightsAcceptedAt });
          else await uploadSuggestionPhoto(result.suggestionId, user.id, uri);
        } catch {
          failed += 1;
        }
      }
      for (const [i, uri] of menus.entries()) {
        setProgress(strings.suggest.uploadingMenus(i + 1, menus.length));
        try {
          if (result.placeId) await uploadPlaceMenu(result.placeId, user.id, uri);
          else await uploadSuggestionMenu(result.suggestionId, user.id, uri);
        } catch {
          menusFailed += 1;
        }
      }
      let hoursFailed = 0;
      for (const [i, uri] of hoursPhotos.entries()) {
        setProgress(strings.suggest.uploadingHoursPhotos(i + 1, hoursPhotos.length));
        try {
          if (result.placeId) await uploadPlaceMenu(result.placeId, user.id, uri, 'hours');
          else await uploadSuggestionMenu(result.suggestionId, user.id, uri, 'hours');
        } catch {
          hoursFailed += 1;
        }
      }
      await clearSuggestionDraft();
      for (const uri of [...photos, ...menus, ...hoursPhotos]) releasePickedImage(uri);
      setPhotos([]);
      setMenus([]);
      setHoursPhotos([]);
      setFailedPhotos(failed);
      setFailedMenus(menusFailed);
      setFailedHoursPhotos(hoursFailed);
      setPublishedSlug(result.placeSlug);
      setSent(true);
    } catch (e) {
      setAwaitingAccount(false);
      setStep('details');
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, [user, city, name, category, address, website, notes, mode, position, photos, menus, hoursPhotos, details, dayPass]);

  // A visitor who finished the form and just signed up gets their suggestion sent right away.
  useEffect(() => {
    if (!hydrated || !ready || !user || !awaitingAccount || sent || autoSending.current) return;
    autoSending.current = true;
    send();
  }, [hydrated, ready, user, awaitingAccount, sent, send]);

  const submit = () => {
    if (!validate()) return;
    if (user) {
      send();
      return;
    }
    setAwaitingAccount(true);
    setStep('account');
  };

  const editDraft = () => {
    setAwaitingAccount(false);
    setStep('details');
  };

  const photoButtonVariant = photos.length === 0 ? 'primary' : 'secondary';
  const pinMoved = Boolean(position?.gps);
  // A hand-placed pin has no GPS accuracy; the phone's fix is kept so "Back to GPS" can restore it.
  const movePin = (next: LatLng) => {
    setPosition((p) => {
      if (!p) return p;
      const gps = p.gps ?? { lat: p.lat, lng: p.lng, accuracy: p.accuracy };
      if (distanceKm(gps, next) * 1000 < PIN_MOVE_MIN_M) return gps;
      return { lat: next.lat, lng: next.lng, accuracy: null, gps };
    });
  };

  const redirect = withFrom('/suggest', from);
  const autoSendPending = Boolean(user && awaitingAccount && !sent);
  const showCityPicker = mode === 'address' || noCityNearby || (!position && !locating && Boolean(locationError));

  const cityPicker = (
    <View style={[styles.field, styles.cityField]}>
      <Text variant="smallStrong">{strings.suggest.city}</Text>
      {city ? (
        <View style={styles.selectedCity}>
          <Icon name="map-pin" size={18} color={colors.accent} />
          <Text variant="bodyStrong" style={styles.selectedCityLabel}>
            {city.label}
          </Text>
          <Button title={strings.suggest.changeCity} variant="ghost" size="sm" onPress={changeCity} />
        </View>
      ) : (
        <CitySearch
          activeCities={cities.data ?? []}
          onSelectActive={(c) => setCity({ id: c.id, label: `${c.name}, ${c.country_name}` })}
          onSelectOther={pickOtherCity}
          onManual={(q) => (q.length >= 2 ? setCity({ id: null, label: q }) : undefined)}
        />
      )}
    </View>
  );

  return (
    <Screen>
      <Head>
        <title>Suggest a place · Cosurfing</title>
      </Head>
      <TopBar title={strings.suggest.title} onBack={back} />
      <Text tone="muted">{strings.suggest.intro}</Text>

      {!isSupabaseConfigured ? <Notice tone="warning" body={strings.common.backendNotConfigured} /> : null}

      {sent ? (
        <>
          {publishedSlug ? (
            <>
              <Notice
                tone="success"
                body={position && mode === 'gps' ? strings.suggest.publishedHere : isAdmin ? strings.suggest.published : strings.suggest.guidePublished}
              />
              <Button title={strings.suggest.viewPlace} onPress={() => router.replace(placeHref(publishedSlug, from))} />
              {isAdmin ? <Button title={strings.suggest.reviewQueue} variant="secondary" onPress={() => router.push('/admin')} /> : null}
            </>
          ) : isAdmin ? (
            <>
              <Notice tone="info" body={city?.id ? strings.suggest.adminNeedsPin : strings.suggest.adminNeedsCity} />
              <Button title={strings.admin.suggestions} variant="secondary" onPress={() => router.push('/admin/suggestions')} />
            </>
          ) : (
            <>
              <Notice tone="success" body={strings.suggest.sent} />
              <Button title={strings.common.back} variant="secondary" onPress={back} />
            </>
          )}
          {failedPhotos > 0 ? <Notice tone="warning" body={strings.suggest.photosFailed(failedPhotos)} /> : null}
          {failedMenus > 0 ? <Notice tone="warning" body={strings.suggest.menusFailed(failedMenus)} /> : null}
          {failedHoursPhotos > 0 ? <Notice tone="warning" body={strings.suggest.hoursPhotosFailed(failedHoursPhotos)} /> : null}
        </>
      ) : !hydrated || autoSendPending ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
          {autoSendPending ? <Text tone="muted">{progress ?? strings.suggest.sending}</Text> : null}
        </View>
      ) : (
        <>
          {!user ? <Steps step={step} /> : null}

          {step === 'account' && !user ? (
            <View style={styles.form}>
              <View style={styles.summary}>
                <Text variant="smallStrong">{name.trim()}</Text>
                <Text variant="small" tone="muted">
                  {[
                    city?.label,
                    mode === 'address'
                      ? address.trim() || null
                      : position
                        ? pinMoved
                          ? strings.suggest.pinnedByHand
                          : strings.suggest.located(position.accuracy)
                        : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              <Notice tone="info" title={strings.suggest.accountTitle} body={strings.suggest.accountBody} />
              <Button title={strings.suggest.createAccount} size="lg" fullWidth onPress={() => router.push(signUpHref(redirect))} />
              <Button title={strings.suggest.logIn} variant="secondary" fullWidth onPress={() => router.push(signUpHref(redirect, 'login'))} />
              <Button title={strings.suggest.editDraft} variant="ghost" size="sm" icon="edit-2" onPress={editDraft} />
            </View>
          ) : (
            <View style={styles.form}>
              <View style={styles.screenshotCard}>
                <View style={styles.groupHeader}>
                  <Text variant="bodyStrong">{strings.suggest.screenshotTitle}</Text>
                  <Text variant="small" tone="muted">
                    {strings.suggest.screenshotBody(MAX_SCREENSHOTS)}
                  </Text>
                </View>
                {screenshotFilled ? (
                  <Notice
                    tone={screenshotFilled.length > 0 ? 'success' : 'info'}
                    body={screenshotFilled.length > 0 ? strings.suggest.screenshotFilled(screenshotFilled) : strings.suggest.screenshotNothingNew}
                  />
                ) : null}
                {screenshotError ? <Notice tone="warning" body={screenshotError} /> : null}
                {user ? (
                  <Button
                    title={screenshotBusy ? strings.suggest.screenshotReading : strings.suggest.screenshotAdd}
                    icon="image"
                    variant="secondary"
                    size="sm"
                    loading={screenshotBusy}
                    disabled={busy || !isSupabaseConfigured}
                    onPress={fillFromScreenshots}
                    style={styles.selfStart}
                  />
                ) : (
                  <Button
                    title={strings.suggest.screenshotLogIn}
                    icon="log-in"
                    variant="secondary"
                    size="sm"
                    onPress={() => router.push(signUpHref(redirect, 'login'))}
                    style={styles.selfStart}
                  />
                )}
              </View>

              <Input
                label={strings.suggest.name}
                value={name}
                onChangeText={setName}
                placeholder={strings.suggest.namePlaceholder}
                maxLength={120}
                autoCapitalize="words"
                autoFocus={!name}
                returnKeyType="done"
              />

              <View style={styles.field}>
                <Text variant="smallStrong">{strings.suggest.location}</Text>
                <View style={styles.chips}>
                  <Chip label={strings.suggest.modeGps} icon="crosshair" selected={mode === 'gps'} onPress={() => setMode('gps')} />
                  <Chip label={strings.suggest.modeAddress} icon="edit-3" selected={mode === 'address'} onPress={() => setMode('address')} />
                </View>
                {mode === 'gps' ? (
                  position ? (
                    <>
                      <View style={styles.locationCard}>
                        <Icon name="map-pin" size={18} color={colors.accent} />
                        <View style={styles.locationText}>
                          <Text variant="bodyStrong">{city?.label ?? strings.suggest.located(null)}</Text>
                          {city || position.accuracy !== null || pinMoved ? (
                            <Text variant="small" tone="muted">
                              {pinMoved
                                ? strings.suggest.pinnedByHand
                                : city
                                  ? strings.suggest.located(position.accuracy)
                                  : strings.suggest.accuracy(position.accuracy!)}
                            </Text>
                          ) : null}
                        </View>
                        <Button title={strings.suggest.relocate} variant="ghost" size="sm" icon="refresh-cw" loading={locating} onPress={locate} />
                      </View>
                      <PinPickerMap
                        position={position}
                        category={category}
                        moved={pinMoved}
                        onChange={movePin}
                        onReset={position.gps ? () => setPosition(position.gps!) : undefined}
                      />
                    </>
                  ) : (
                    <Button
                      title={locating ? strings.suggest.locating : strings.suggest.locate}
                      icon="crosshair"
                      variant="secondary"
                      fullWidth
                      loading={locating}
                      onPress={locate}
                    />
                  )
                ) : null}
                {mode === 'gps' && !pinMoved && position?.accuracy && position.accuracy > LOW_ACCURACY_M ? (
                  <Notice tone="warning" body={strings.suggest.lowAccuracy} />
                ) : null}
                {mode === 'gps' && locationError ? <Notice tone="warning" body={locationError} /> : null}
                {mode === 'gps' && noCityNearby ? (
                  <Text variant="small" tone="muted">
                    {strings.suggest.gpsNoCity}
                  </Text>
                ) : null}
              </View>

              {showCityPicker ? cityPicker : null}
              {mode === 'address' ? (
                <Input label={strings.suggest.address} optional value={address} onChangeText={setAddress} placeholder="Street and number" maxLength={200} />
              ) : null}

              <View style={styles.field}>
                <Text variant="smallStrong">
                  {strings.suggest.photos}
                  <Text variant="small" tone="muted">
                    {'  '}
                    {strings.suggest.photosMoreIsBetter}
                  </Text>
                </Text>
                <PhotoCoach count={photos.length} />
                {photos.length > 0 ? (
                  <View style={styles.thumbs}>
                    {photos.map((uri) => (
                      <View key={uri} style={styles.thumb}>
                        <Image source={{ uri }} style={styles.thumbImage} contentFit="cover" />
                        <Pressable
                          onPress={() => {
                            releasePickedImage(uri);
                            setPhotos((p) => p.filter((u) => u !== uri));
                          }}
                          disabled={busy}
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel={strings.suggest.removePhoto}
                          style={styles.thumbRemove}
                        >
                          <Icon name="x" size={14} color={colors.surface} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ) : null}
                {photoError ? <Notice tone="danger" body={photoError} /> : null}
                {photos.length < MAX_SUGGESTION_PHOTOS ? (
                  <View style={styles.chips}>
                    {Platform.OS === 'web' ? (
                      <Button title={strings.suggest.addPhotos} icon="camera" variant={photoButtonVariant} size="md" loading={photoBusy} onPress={() => addPhotos('library')} />
                    ) : (
                      <>
                        <Button title={strings.suggest.takePhoto} icon="camera" variant={photoButtonVariant} size="md" onPress={() => addPhotos('camera')} />
                        <Button title={strings.suggest.choosePhotos} icon="image" variant="secondary" size="md" loading={photoBusy} onPress={() => addPhotos('library')} />
                      </>
                    )}
                  </View>
                ) : null}
              </View>

              <View style={styles.details}>
                <View style={styles.detailsHeader}>
                  <Text variant="bodyStrong">{strings.suggest.details}</Text>
                  <Text variant="small" tone="muted">
                    {strings.suggest.detailsHint}
                  </Text>
                </View>
                <View style={styles.detailsBody}>
                  <View style={styles.field}>
                    <Text variant="smallStrong">{strings.suggest.category}</Text>
                    <View style={styles.chips}>
                      <Chip label={strings.explore.coworking} icon="briefcase" color={colors.coworking} selected={category === 'coworking'} onPress={() => setCategory('coworking')} />
                      <Chip label={strings.explore.cafe} icon="coffee" color={colors.cafe} selected={category === 'cafe'} onPress={() => setCategory('cafe')} />
                      <Chip label={strings.explore.library} icon="book-open" color={colors.library} selected={category === 'library'} onPress={() => setCategory('library')} />
                      <Chip label={strings.explore.coliving} icon="home" color={colors.coliving} selected={category === 'coliving'} onPress={() => setCategory('coliving')} />
                      <Chip label={strings.explore.active} icon="mountain" color={colors.active} selected={category === 'active'} onPress={() => setCategory('active')} />
                      <Chip label={strings.explore.hotel} icon="hotel" color={colors.hotel} selected={category === 'hotel'} onPress={() => setCategory('hotel')} />
                    </View>
                  </View>

                  <DetailsGroup title={strings.suggest.sectionContact}>
                    {mode === 'gps' ? (
                      <Input
                        label={strings.suggest.address}
                        optional
                        value={address}
                        onChangeText={editAddress}
                        placeholder="Street and number"
                        hint={addressFromPin ? strings.suggest.addressFromPin : undefined}
                        maxLength={200}
                      />
                    ) : null}
                    <Input
                      label={strings.suggest.website}
                      optional
                      value={website}
                      onChangeText={setWebsite}
                      placeholder="example.com"
                      autoCapitalize="none"
                      keyboardType="url"
                      maxLength={200}
                    />
                    <Input label={strings.suggest.phone} optional value={details.phone ?? ''} onChangeText={(v) => setDetail('phone', v)} keyboardType="phone-pad" maxLength={40} />
                    <Input
                      label={strings.suggest.nameLocal}
                      optional
                      value={details.name_local ?? ''}
                      onChangeText={(v) => setDetail('name_local', v)}
                      hint={strings.suggest.nameLocalHint}
                      maxLength={120}
                    />
                  </DetailsGroup>

                  <DetailsGroup title={strings.suggest.sectionHours}>
                    {details.hours ? (
                      <>
                        <WeeklyHoursEditor value={details.hours} onChange={(h) => setDetail('hours', h)} category={category} />
                        <Button title={strings.suggest.hoursRemove} icon="x" variant="ghost" size="sm" onPress={() => setDetail('hours', undefined)} style={styles.selfStart} />
                      </>
                    ) : (
                      <Button
                        title={strings.suggest.hoursAdd}
                        icon="clock"
                        variant="secondary"
                        size="sm"
                        onPress={() => setDetail('hours', presetHours(defaultPreset(category)))}
                        style={styles.selfStart}
                      />
                    )}
                    <SheetPhotos
                      label={strings.suggest.hoursPhotos}
                      hint={strings.suggest.hoursPhotosHint}
                      addLabel={strings.suggest.addHoursPhotos}
                      removeLabel={strings.suggest.removeHoursPhoto}
                      uris={hoursPhotos}
                      error={hoursPhotoError}
                      loading={hoursPhotoBusy}
                      disabled={busy}
                      onAdd={addHoursPhotos}
                      onRemove={(uri) => {
                        releasePickedImage(uri);
                        setHoursPhotos((h) => h.filter((u) => u !== uri));
                      }}
                    />
                  </DetailsGroup>

                  <DetailsGroup title={strings.suggest.sectionWork} hint={strings.suggest.choiceHint}>
                    <Choice label={strings.suggest.access} value={details.access} options={ACCESS_OPTIONS} onChange={(v) => setDetail('access', v)} />
                    <Input
                      label={strings.suggest.accessNote}
                      optional
                      value={details.access_note ?? ''}
                      onChangeText={(v) => setDetail('access_note', v)}
                      placeholder={strings.suggest.accessNotePlaceholder}
                      maxLength={200}
                    />
                    <Choice label={strings.suggest.wifi} value={details.wifi} options={WIFI_OPTIONS} onChange={(v) => setDetail('wifi', v)} />
                    <Choice label={strings.suggest.internetFee} value={details.internet_fee} options={INTERNET_FEE_OPTIONS} onChange={(v) => setDetail('internet_fee', v)} />
                    <Choice label={strings.suggest.power} value={details.power_outlets} options={POWER_OPTIONS} onChange={(v) => setDetail('power_outlets', v)} />
                    <Choice label={strings.suggest.focus} value={details.focus} options={FOCUS_OPTIONS} onChange={(v) => setDetail('focus', v)} />
                    <Choice label={strings.suggest.calls} value={details.calls} options={CALLS_OPTIONS} onChange={(v) => setDetail('calls', v)} />
                    <Choice label={strings.suggest.outdoorSeating} value={details.outdoor_seating} options={YES_NO_OPTIONS} onChange={(v) => setDetail('outdoor_seating', v)} />
                    <Choice label={strings.suggest.wheelchair} value={details.wheelchair} options={WHEELCHAIR_OPTIONS} onChange={(v) => setDetail('wheelchair', v)} />
                    <Input
                      label={strings.suggest.laptopRules}
                      optional
                      value={details.laptop_rules ?? ''}
                      onChangeText={(v) => setDetail('laptop_rules', v)}
                      placeholder={strings.suggest.laptopRulesPlaceholder}
                      multiline
                      maxLength={500}
                    />
                  </DetailsGroup>

                  <DetailsGroup title={strings.suggest.sectionPrices}>
                    <Choice label={strings.suggest.priceLevel} value={details.price_level} options={PRICE_LEVEL_OPTIONS} onChange={(v) => setDetail('price_level', v)} />
                    <Input
                      label={strings.suggest.dayPass}
                      optional
                      value={dayPass}
                      onChangeText={setDayPass}
                      keyboardType="decimal-pad"
                      placeholder="15"
                      hint={strings.suggest.dayPassHint}
                      maxLength={10}
                    />
                    <SheetPhotos
                      label={strings.suggest.menuPhotos}
                      hint={strings.suggest.menuPhotosHint}
                      addLabel={strings.suggest.addMenuPhotos}
                      removeLabel={strings.suggest.removeMenuPhoto}
                      uris={menus}
                      error={menuError}
                      loading={menuBusy}
                      disabled={busy}
                      onAdd={addMenus}
                      onRemove={(uri) => {
                        releasePickedImage(uri);
                        setMenus((m) => m.filter((u) => u !== uri));
                      }}
                    />
                  </DetailsGroup>

                  {hasNonGuestAccess(category) ? (
                    <DetailsGroup title={category === 'coliving' ? strings.owner.sectionColiving : category === 'active' ? strings.owner.sectionActive : strings.owner.sectionHotel}>
                      <Choice
                        label={category === 'coliving' ? strings.owner.nonGuestWork : category === 'active' ? strings.owner.nonGuestWorkActive : strings.owner.nonGuestWorkHotel}
                        value={details.non_guest_work}
                        options={YES_NO_OPTIONS}
                        onChange={(v) => setDetail('non_guest_work', v)}
                      />
                      <Input label={strings.owner.nonGuestNote} optional value={details.non_guest_note ?? ''} onChangeText={(v) => setDetail('non_guest_note', v)} maxLength={200} />
                      {category === 'coliving' ? (
                        <>
                          <Choice label={strings.owner.season} value={details.season} options={SEASON_OPTIONS} onChange={(v) => setDetail('season', v)} />
                          <Input label={strings.owner.seasonNote} optional value={details.season_note ?? ''} onChangeText={(v) => setDetail('season_note', v)} maxLength={200} />
                          <Input label={strings.owner.minStay} optional value={details.min_stay ?? ''} onChangeText={(v) => setDetail('min_stay', v)} maxLength={60} />
                        </>
                      ) : null}
                    </DetailsGroup>
                  ) : null}

                  <Input
                    label={strings.suggest.notes}
                    optional
                    value={notes}
                    onChangeText={setNotes}
                    placeholder={strings.suggest.notesPlaceholder}
                    multiline
                    maxLength={1000}
                  />
                </View>
              </View>

              {photos.length < FEW_PHOTOS ? (
                <Notice tone="plus" body={photos.length === 0 ? strings.suggest.photosNudge : strings.suggest.photosNudgeFew(photos.length)}>
                  <Button
                    title={strings.suggest.addPhotos}
                    icon="camera"
                    variant="plus"
                    size="sm"
                    loading={photoBusy}
                    onPress={() => addPhotos('library')}
                    style={styles.selfStart}
                  />
                </Notice>
              ) : null}
              {error ? <Notice tone="danger" body={error} /> : null}
              <Text variant="small" tone="muted">
                {strings.suggest.researchNote}{' '}
                {isAdmin
                  ? strings.suggest.adminReviewNote
                  : isLocalGuide
                    ? strings.suggest.guideReviewNote
                    : strings.suggest.reviewNote}
                {!user ? ` ${strings.suggest.draftSaved}` : ''}
              </Text>
              <Button
                title={progress ?? (user ? (publishesDirectly ? strings.suggest.publish : strings.suggest.submit) : strings.suggest.continueToAccount)}
                size="lg"
                fullWidth
                loading={busy}
                onPress={submit}
                disabled={!isSupabaseConfigured || locating}
              />
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

/** Photos of a menu or opening hours sign, kept locally until the suggestion is sent. */
function SheetPhotos({
  label,
  hint,
  addLabel,
  removeLabel,
  uris,
  error,
  loading,
  disabled,
  onAdd,
  onRemove,
}: {
  label: string;
  hint: string;
  addLabel: string;
  removeLabel: string;
  uris: string[];
  error: string | null;
  loading: boolean;
  disabled: boolean;
  onAdd: () => void;
  onRemove: (uri: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text variant="smallStrong">
        {label}
        <Text variant="small" tone="muted">
          {'  '}optional
        </Text>
      </Text>
      {uris.length > 0 ? (
        <View style={styles.thumbs}>
          {uris.map((uri) => (
            <View key={uri} style={styles.thumb}>
              <Image source={{ uri }} style={styles.thumbImage} contentFit="cover" />
              <Pressable
                onPress={() => onRemove(uri)}
                disabled={disabled}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={removeLabel}
                style={styles.thumbRemove}
              >
                <Icon name="x" size={14} color={colors.surface} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <Text variant="small" tone="muted">
          {hint}
        </Text>
      )}
      {error ? <Notice tone="danger" body={error} /> : null}
      {uris.length < MAX_MENU_PHOTOS_PER_UPLOAD ? (
        <Button title={addLabel} icon="camera" variant="secondary" size="sm" loading={loading} onPress={onAdd} style={styles.selfStart} />
      ) : null}
    </View>
  );
}

/** Pushes people to add more photos, with a progress bar towards SUGGESTION_PHOTOS_GOAL. */
function PhotoCoach({ count }: { count: number }) {
  const s = strings.suggest;
  if (count === 0) return <Notice tone="plus" title={s.photosEmptyTitle} body={s.photosEmptyBody(MAX_SUGGESTION_PHOTOS)} />;
  const [title, body] =
    count >= MAX_SUGGESTION_PHOTOS
      ? [s.photosMaxTitle(MAX_SUGGESTION_PHOTOS), s.photosMaxBody]
      : count >= SUGGESTION_PHOTOS_GOAL
        ? [s.photosGoalTitle(count), s.photosGoalBody(MAX_SUGGESTION_PHOTOS - count)]
        : [s.photosProgressTitle(count, SUGGESTION_PHOTOS_GOAL), s.photosProgressBody(SUGGESTION_PHOTOS_GOAL - count)];
  const progress = Math.min(1, count / SUGGESTION_PHOTOS_GOAL);
  return (
    <Notice tone={count >= SUGGESTION_PHOTOS_GOAL ? 'success' : 'plus'} title={title} body={body}>
      <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: SUGGESTION_PHOTOS_GOAL, now: Math.min(count, SUGGESTION_PHOTOS_GOAL) }}>
        <View style={[styles.progressFill, { width: `${progress * 100}%`, backgroundColor: count >= SUGGESTION_PHOTOS_GOAL ? colors.success : colors.plus }]} />
      </View>
    </Notice>
  );
}

function DetailsGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <View style={styles.groupHeader}>
        <Text variant="bodyStrong">{title}</Text>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Chips for one place fact; tapping the selected chip clears it again (unknown). */
function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | undefined;
  options: readonly (readonly [T, string])[];
  onChange: (v: T | undefined) => void;
}) {
  return (
    <View style={styles.field}>
      <Text variant="smallStrong">{label}</Text>
      <View style={styles.chips}>
        {options.map(([v, l]) => (
          <Chip key={String(v)} label={l} selected={value === v} onPress={() => onChange(value === v ? undefined : v)} />
        ))}
      </View>
    </View>
  );
}

function Steps({ step }: { step: Step }) {
  const items: { key: Step; label: string }[] = [
    { key: 'details', label: strings.suggest.stepDetails },
    { key: 'account', label: strings.suggest.stepAccount },
  ];
  const current = items.findIndex((i) => i.key === step);
  return (
    <View style={styles.steps}>
      {items.map((item, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <View key={item.key} style={styles.step}>
            <View style={[styles.stepDot, (active || done) && styles.stepDotActive]}>
              {done ? (
                <Icon name="check" size={14} color={colors.onAccent} />
              ) : (
                <Text variant="caption" style={{ color: active ? colors.onAccent : colors.textMuted }}>
                  {index + 1}
                </Text>
              )}
            </View>
            <Text variant="smallStrong" tone={active ? 'default' : 'muted'}>
              {item.label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.lg,
  },
  field: {
    gap: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  center: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xxl,
  },
  steps: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.lg,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgMuted,
  },
  stepDotActive: {
    backgroundColor: colors.accent,
  },
  cityField: {
    zIndex: 20,
  },
  selectedCity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    minHeight: 56,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  selectedCityLabel: {
    flex: 1,
  },
  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    paddingVertical: spacing.sm,
    minHeight: 56,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  locationText: {
    flex: 1,
    gap: 2,
  },
  thumbs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  thumb: {
    width: 80,
    height: 80,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.bgMuted,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbRemove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  details: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  detailsHeader: {
    gap: 2,
    padding: spacing.lg,
  },
  detailsBody: {
    gap: spacing.xl,
    padding: spacing.lg,
    paddingTop: 0,
  },
  group: {
    gap: spacing.lg,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  groupHeader: {
    gap: 2,
  },
  screenshotCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  progressTrack: {
    height: 6,
    marginTop: spacing.xs,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: colors.bgMuted,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  summary: {
    gap: 2,
    padding: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.bgSubtle,
  },
});

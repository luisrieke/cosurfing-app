import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';

import { strings } from '@/lib/strings';
import type { LatLng } from '@/lib/types';

type Status = 'idle' | 'loading' | 'ready' | 'denied' | 'error';

// On web, expo-location asks the browser with `maximumAge: Infinity` and spreads our options over it,
// so without these every request returns the first fix of the page until it is reloaded.
const POSITION_OPTIONS: Location.LocationOptions & PositionOptions = {
  accuracy: Location.Accuracy.Balanced,
  maximumAge: 0,
  timeout: 15000,
};

// On web the options go to navigator.geolocation.watchPosition as they are, so it needs enableHighAccuracy itself.
const WATCH_OPTIONS: Location.LocationOptions & PositionOptions = {
  accuracy: Location.Accuracy.High,
  enableHighAccuracy: true,
  maximumAge: 0,
  distanceInterval: 5,
  timeInterval: 3000,
};

/** After the first fix the position keeps following the visitor while they walk. */
export function useUserLocation() {
  const [location, setLocation] = useState<LatLng | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const watch = useRef<Location.LocationSubscription | 'starting' | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (watch.current && watch.current !== 'starting') watch.current.remove();
      watch.current = null;
    };
  }, []);

  const startWatching = useCallback(async () => {
    if (watch.current) return;
    watch.current = 'starting';
    try {
      const sub = await Location.watchPositionAsync(WATCH_OPTIONS, (pos) => {
        if (!mounted.current) return;
        setLocation((prev) =>
          prev && prev.lat === pos.coords.latitude && prev.lng === pos.coords.longitude
            ? prev
            : { lat: pos.coords.latitude, lng: pos.coords.longitude },
        );
      });
      if (mounted.current) watch.current = sub;
      else sub.remove();
    } catch {
      // The first fix stays on the map; "Near me" tries again.
      watch.current = null;
    }
  }, []);

  const request = useCallback(async (): Promise<LatLng | null> => {
    setStatus('loading');
    setMessage(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setStatus('denied');
        setMessage(strings.explore.locationDenied);
        return null;
      }
      const pos = await Location.getCurrentPositionAsync(POSITION_OPTIONS);
      const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setLocation(next);
      setStatus('ready');
      void startWatching();
      return next;
    } catch {
      setStatus('error');
      setMessage(strings.explore.locationUnavailable);
      return null;
    }
  }, [startWatching]);

  return { location, status, message, request, clearMessage: () => setMessage(null) };
}

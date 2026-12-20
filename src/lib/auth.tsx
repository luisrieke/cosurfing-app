import type { Session, User } from '@supabase/supabase-js';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { getFavoriteIds, getMyOwnedPlaces, getProfile, setFavorite as persistFavorite } from './queries';
import { supabase } from './supabase';
import type { Profile } from './types';

interface AuthState {
  ready: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  isAdmin: boolean;
  /** Trusted contributor: new changes go live without admin review. */
  isLocalGuide: boolean;
  /** Places this user may edit as the venue (place_owners). */
  ownedPlaceIds: Set<string>;
  favoriteIds: Set<string>;
  refresh: () => Promise<void>;
  /** Saved = in at least one of the member's collections; the sheet keeps this in step. */
  setFavorite: (placeId: string, on: boolean) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Without a configured backend there is nothing to load: we are ready immediately.
  const [ready, setReady] = useState(!supabase);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLocalGuide, setIsLocalGuide] = useState(false);
  const [ownedPlaceIds, setOwnedPlaceIds] = useState<Set<string>>(new Set());
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const loadId = useRef(0);

  const loadUserData = useCallback(async (user: User | null) => {
    const id = ++loadId.current;
    if (!user || !supabase) {
      setProfile(null);
      setIsAdmin(false);
      setIsLocalGuide(false);
      setOwnedPlaceIds(new Set());
      setFavoriteIds(new Set());
      return;
    }
    const [profileRes, adminRes, guideRes, favRes, ownedRes] = await Promise.allSettled([
      getProfile(user.id),
      supabase.rpc('is_admin'),
      supabase.rpc('is_local_guide'),
      getFavoriteIds(user.id),
      getMyOwnedPlaces(),
    ]);
    if (id !== loadId.current) return;
    setProfile(profileRes.status === 'fulfilled' ? profileRes.value : null);
    setIsAdmin(adminRes.status === 'fulfilled' ? Boolean(adminRes.value.data) : false);
    setIsLocalGuide(guideRes.status === 'fulfilled' ? Boolean(guideRes.value.data) : false);
    setFavoriteIds(favRes.status === 'fulfilled' ? favRes.value : new Set());
    setOwnedPlaceIds(ownedRes.status === 'fulfilled' ? new Set(ownedRes.value.map((p) => p.id)) : new Set());
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        setSession(data.session);
        await loadUserData(data.session?.user ?? null);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      void loadUserData(next?.user ?? null);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadUserData]);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    setSession(data.session);
    await loadUserData(data.session?.user ?? null);
  }, [loadUserData]);

  const setFavorite = useCallback(
    async (placeId: string, on: boolean) => {
      const user = session?.user;
      if (!user || favoriteIds.has(placeId) === on) return;
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (on) next.add(placeId);
        else next.delete(placeId);
        return next;
      });
      try {
        await persistFavorite(user.id, placeId, on);
      } catch {
        setFavoriteIds((prev) => {
          const next = new Set(prev);
          if (on) next.delete(placeId);
          else next.add(placeId);
          return next;
        });
      }
    },
    [session, favoriteIds],
  );

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut();
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      session,
      user: session?.user ?? null,
      profile,
      isAdmin,
      isLocalGuide,
      ownedPlaceIds,
      favoriteIds,
      refresh,
      setFavorite,
      signOut,
    }),
    [ready, session, profile, isAdmin, isLocalGuide, ownedPlaceIds, favoriteIds, refresh, setFavorite, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

import type { ViewStyle } from 'react-native';

import type { ScratchPoint } from '@/lib/scratchMap';
import type { LatLng, MyPlaceContribution, PlaceCategory } from '@/lib/types';

/** What a pin stands for: a place of some category, or a time-limited retreat. */
export type MarkerKind = PlaceCategory | 'retreat';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  category: MarkerKind;
  name: string;
  /** Drawn as a green ring: light for a review or photos without a review, dark for a review with photos. */
  mine?: MyPlaceContribution;
  /** The venue told us laptop work is not allowed: drawn grey and faded. */
  forbidden?: boolean;
  /** A retreat spot with nothing planned soon: drawn grey and faded like `forbidden`, but still a place. */
  dormant?: boolean;
  /** Several things share this pin (retreat dates in one spot): shown as a number on the pin. */
  count?: number;
}

/** Several places drawn as one bubble, used when the map is zoomed out too far for single pins. */
export interface MapCluster {
  id: string;
  lat: number;
  lng: number;
  count: number;
  /** City name when the bubble stands for one city or is dominated by one. */
  label: string | null;
  /** Where a tap should take the camera. */
  target: { lat: number; lng: number; zoom: number };
}

export interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface MapViewport {
  center: LatLng;
  zoom: number;
  bounds: MapBounds;
}

export interface MapProps {
  center: LatLng;
  zoom: number;
  markers: MapMarker[];
  clusters?: MapCluster[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onClusterPress?: (cluster: MapCluster) => void;
  userLocation: LatLng | null;
  /** Called once the map is ready and after every pan or zoom. */
  onMoveEnd?: (viewport: MapViewport) => void;
  /** Show zoom controls (desktop web). */
  showControls?: boolean;
  /**
   * Scratch map: lay a light grey veil over the world with soft round clearings around these points
   * (see src/lib/scratchMap.ts). Undefined or null draws no veil.
   */
  fog?: readonly ScratchPoint[] | null;
  /** False renders a static preview that ignores pan, zoom and taps (default true). */
  interactive?: boolean;
  style?: ViewStyle;
}

export interface MapHandle {
  /** Move the camera. `offsetY` shifts the target up by this many pixels (to clear a bottom sheet). */
  flyTo: (target: LatLng, zoom?: number, offsetY?: number) => void;
  fitMarkers: (padding?: { top: number; right: number; bottom: number; left: number }) => void;
  /** Frame an area (an island, a region, a country, a neighbourhood). */
  fitBounds: (bounds: MapBounds, padding?: { top: number; right: number; bottom: number; left: number }, maxZoom?: number) => void;
}

/** The scratch map's blind spots: a light grey veil over places the member has not been to yet. */
export const FOG_COLOR = '#2E2E32';
export const FOG_OPACITY = 0.22;
/** A clearing around a visited place: fully clear in the middle, fading into the veil towards this radius. */
export const CLEARING_RADIUS_M = 6000;

import type * as MapLibre from 'maplibre-gl';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { clearingRadiusStops, pointsGeoJson, type ScratchPoint } from '@/lib/scratchMap';
import { colors } from '@/lib/theme';

import { clusterCountLabel, clusterSize } from './cluster';
import { FORBIDDEN_PIN_OPACITY, pinColor, pinCountLabel, pinIconPaths, pinLabel } from './pinSvg';
import { CLEARING_RADIUS_M, FOG_COLOR, FOG_OPACITY, type MapCluster, type MapHandle, type MapProps, type MarkerKind } from './types';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const CSS_ID = 'cosurfing-map-css';

// MapLibre is about a megabyte of script. It loads in its own chunk once a map mounts, so the first
// paint of every page does not wait for it.
let maplibrePromise: Promise<typeof MapLibre> | null = null;
function loadMapLibre(): Promise<typeof MapLibre> {
  maplibrePromise ??= import('./maplibre').then((m) => m.ready);
  maplibrePromise.catch(() => {
    maplibrePromise = null;
  });
  return maplibrePromise;
}

// MapLibre positions a marker by setting `transform` on the element it is given, every frame.
// That element (.cs-marker) must therefore have no transform or transition of its own, or pins
// lag behind the map while panning and zooming. Visual effects live on the inner .cs-pin.
const css = `
.cs-marker { width: 36px; height: 44px; }
.cs-marker--selected { z-index: 5; }
.cs-pin { position: relative; display: block; width: 36px; height: 44px; border: 0; padding: 0; background: transparent; cursor: pointer; transform-origin: 50% 100%; transition: transform 160ms ease; }
.cs-pin:focus-visible { outline: 2px solid ${colors.accent}; outline-offset: 2px; border-radius: 18px; }
.cs-pin__body { position: absolute; left: 2px; top: 2px; width: 32px; height: 32px; border-radius: 16px; border: 2px solid #fff; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 6px rgba(58,46,36,0.3); }
.cs-pin__tail { position: absolute; left: 50%; bottom: 4px; width: 10px; height: 10px; margin-left: -5px; transform: rotate(45deg); border-radius: 1px; box-shadow: 2px 2px 3px rgba(58,46,36,0.15); }
.cs-pin svg { width: 16px; height: 16px; stroke: #fff; fill: none; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.cs-marker--selected .cs-pin { transform: scale(1.25); }
.cs-marker--selected .cs-pin__body { border-color: ${colors.text}; }
.cs-marker--reviewed .cs-pin__body, .cs-marker--photo-only .cs-pin__body { box-shadow: 0 0 0 3px ${colors.mineReviewed}, 0 2px 6px rgba(58,46,36,0.3); }
.cs-marker--photos .cs-pin__body { box-shadow: 0 0 0 3px ${colors.mineWithPhotos}, 0 2px 6px rgba(58,46,36,0.3); }
.cs-marker--forbidden .cs-pin { opacity: ${FORBIDDEN_PIN_OPACITY}; }
.cs-marker--forbidden .cs-pin__body, .cs-marker--forbidden .cs-pin__tail { background: ${colors.workForbidden} !important; }
.cs-pin__count { position: absolute; top: -3px; right: -5px; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box; border-radius: 9px; border: 2px solid #fff; background: ${colors.text}; color: #fff; font: 700 10px/14px system-ui, sans-serif; text-align: center; box-shadow: 0 1px 3px rgba(58,46,36,0.3); }
.cs-pin__count:empty { display: none; }
.cs-cluster { display: flex; flex-direction: column; align-items: center; gap: 2px; border: 0; padding: 0; background: transparent; cursor: pointer; font-family: inherit; }
.cs-cluster__bubble { display: flex; align-items: center; justify-content: center; border-radius: 999px; background: ${colors.accent}; color: #fff; font-weight: 700; font-size: 13px; border: 2px solid #fff; box-shadow: 0 0 0 4px ${colors.sunny}99, 0 2px 6px rgba(58,46,36,0.3); }
.cs-cluster__label { max-width: 140px; padding: 1px 6px; border-radius: 6px; background: rgba(255,255,255,0.85); color: ${colors.text}; font-size: 11px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cs-cluster:hover .cs-cluster__bubble, .cs-cluster:focus-visible .cs-cluster__bubble { filter: brightness(1.08); }
.cs-user { width: 18px; height: 18px; border-radius: 9px; background: #1D6FE8; border: 3px solid #fff; box-shadow: 0 0 0 6px rgba(29,111,232,0.2); }
.maplibregl-ctrl-attrib { font-size: 10px; }
.maplibregl-ctrl-group { border-radius: 999px !important; overflow: hidden; background: ${colors.glassStrong} !important; backdrop-filter: blur(18px) saturate(1.1); -webkit-backdrop-filter: blur(18px) saturate(1.1); border: 1px solid ${colors.glassBorder} !important; box-shadow: 0 1px 2px rgba(58,46,36,0.08), 0 8px 24px rgba(58,46,36,0.08) !important; }
.maplibregl-ctrl-group button { width: 36px !important; height: 36px !important; }
`;

/** Repaint the grey Positron base map in the app's bright, fresh palette. */
const MAP_TINT = {
  land: '#FCFAF2',
  water: '#B4DCEB',
  park: '#D3EDC6',
  wood: '#CBE6BC',
  building: '#F2ECDD',
} as const;

function brightenBaseMap(map: MapLibre.Map) {
  const set = (id: string, prop: Parameters<MapLibre.Map['setPaintProperty']>[1], value: string) => {
    try {
      map.setPaintProperty(id, prop, value);
    } catch {
      // Layer property not supported; leave the default.
    }
  };
  for (const layer of map.getStyle().layers ?? []) {
    const id = layer.id.toLowerCase();
    if (layer.type === 'background') set(layer.id, 'background-color', MAP_TINT.land);
    else if (layer.type === 'fill') {
      if (id.includes('water') || id.includes('ocean')) set(layer.id, 'fill-color', MAP_TINT.water);
      else if (id.includes('park')) set(layer.id, 'fill-color', MAP_TINT.park);
      else if (id.includes('wood') || id.includes('grass')) set(layer.id, 'fill-color', MAP_TINT.wood);
      else if (id.includes('building')) set(layer.id, 'fill-color', MAP_TINT.building);
    } else if (layer.type === 'line' && id.includes('waterway')) set(layer.id, 'line-color', MAP_TINT.water);
  }
}

const FOG_SOURCE = 'cs-fog';
const FOG_LAYER = 'cs-fog';

/** The veil's colour as rgba at a share of its full opacity. */
function veil(share: number): string {
  const n = parseInt(FOG_COLOR.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.round(FOG_OPACITY * share * 1000) / 1000})`;
}

/**
 * The scratch map's veil, drawn as an inverted heatmap: where no visited place is near, the density is 0
 * and the veil is at full strength; around each place the density rises and the veil fades out softly,
 * so clearings are round and have no hard edge. Places close together merge into one clearing.
 */
function fogLayer(): MapLibre.HeatmapLayerSpecification {
  return {
    id: FOG_LAYER,
    type: 'heatmap',
    source: FOG_SOURCE,
    paint: {
      'heatmap-weight': 1,
      'heatmap-intensity': 3,
      // Metres, not pixels: the clearing keeps its size on the ground as the map zooms. 50° N fits most places.
      'heatmap-radius': ['interpolate', ['exponential', 2], ['zoom'], ...clearingRadiusStops(CLEARING_RADIUS_M, 50, 16, 900)],
      'heatmap-opacity': 1,
      'heatmap-color': [
        'interpolate',
        ['linear'],
        ['heatmap-density'],
        0,
        veil(1),
        0.1,
        veil(0.85),
        0.3,
        veil(0.45),
        0.55,
        veil(0.12),
        0.75,
        veil(0),
      ],
    } as MapLibre.HeatmapLayerSpecification['paint'],
  };
}

/**
 * Draws, updates or removes the scratch map's veil. It needs a loaded style: until then it waits for the
 * map to settle, and the style.load handler calls it again whenever the style is (re)built.
 */
function applyFog(map: MapLibre.Map, getPoints: () => readonly ScratchPoint[] | null | undefined) {
  if (!map.isStyleLoaded()) {
    map.once('idle', () => applyFog(map, getPoints));
    return;
  }
  const points = getPoints();
  const source = map.getSource(FOG_SOURCE) as MapLibre.GeoJSONSource | undefined;
  if (!points) {
    if (map.getLayer(FOG_LAYER)) map.removeLayer(FOG_LAYER);
    if (source) map.removeSource(FOG_SOURCE);
    return;
  }
  if (source) {
    source.setData(pointsGeoJson(points));
    return;
  }
  map.addSource(FOG_SOURCE, { type: 'geojson', data: pointsGeoJson(points) });
  map.addLayer(fogLayer());
}

function ensureCss() {
  if (typeof document === 'undefined' || document.getElementById(CSS_ID)) return;
  const style = document.createElement('style');
  style.id = CSS_ID;
  style.textContent = css;
  document.head.appendChild(style);
}

function buildPin(category: MarkerKind, name: string): { root: HTMLDivElement; button: HTMLButtonElement } {
  const root = document.createElement('div');
  root.className = 'cs-marker';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'cs-pin';
  button.setAttribute('aria-label', name);
  const color = pinColor(category);
  button.innerHTML = `<span class="cs-pin__tail" style="background:${color}"></span><span class="cs-pin__body" style="background:${color}"><svg viewBox="0 0 24 24" aria-hidden="true">${pinIconPaths[category]}</svg></span><span class="cs-pin__count" aria-hidden="true"></span>`;
  root.appendChild(button);
  return { root, button };
}

function buildCluster(cluster: MapCluster): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'cs-cluster';
  el.setAttribute('aria-label', cluster.label ? `${cluster.label}: ${cluster.count}` : String(cluster.count));
  const size = clusterSize(cluster.count);
  const bubble = document.createElement('span');
  bubble.className = 'cs-cluster__bubble';
  bubble.style.width = `${size}px`;
  bubble.style.height = `${size}px`;
  bubble.textContent = clusterCountLabel(cluster.count);
  el.appendChild(bubble);
  if (cluster.label) {
    const label = document.createElement('span');
    label.className = 'cs-cluster__label';
    label.textContent = cluster.label;
    el.appendChild(label);
  }
  return el;
}

export const PlacesMap = forwardRef<MapHandle, MapProps>(function PlacesMap(
  { center, zoom, markers, clusters, selectedId, onSelect, onClusterPress, userLocation, onMoveEnd, showControls, interactive = true, fog, style },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const libRef = useRef<typeof MapLibre | null>(null);
  const mapRef = useRef<MapLibre.Map | null>(null);
  // Bumped when a map has been created, so the sync effects below run against it.
  const [mapReady, setMapReady] = useState(0);
  const pendingMoveRef = useRef<((map: MapLibre.Map, maplibregl: typeof MapLibre) => void) | null>(null);
  const markerRefs = useRef<Map<string, { marker: MapLibre.Marker; el: HTMLDivElement; button: HTMLButtonElement; category: MarkerKind }>>(
    new Map(),
  );
  const clusterRefs = useRef<Map<string, MapLibre.Marker>>(new Map());
  const userMarkerRef = useRef<MapLibre.Marker | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onClusterPressRef = useRef(onClusterPress);
  onClusterPressRef.current = onClusterPress;
  const onMoveEndRef = useRef(onMoveEnd);
  onMoveEndRef.current = onMoveEnd;
  const markersRef = useRef(markers);
  markersRef.current = markers;
  const fogRef = useRef(fog);
  fogRef.current = fog;

  // The map is created once with the mount-time view; later camera moves go through
  // flyTo / fitMarkers. A snapshot, not the live props, is therefore the effect's input.
  const [initialView] = useState(() => ({
    center: [center.lng, center.lat] as [number, number],
    zoom,
    showControls,
    interactive,
  }));
  // A screen deeper in the stack tears its map down (see app/_layout.tsx) and builds it again on return,
  // which must reopen the camera where the user left it.
  const cameraRef = useRef({ center: initialView.center, zoom: initialView.zoom });

  useEffect(() => {
    let cancelled = false;
    let map: MapLibre.Map | null = null;
    const markerStore = markerRefs.current;
    const clusterStore = clusterRefs.current;
    ensureCss();
    loadMapLibre()
      .then((maplibregl) => {
        if (cancelled || !containerRef.current || mapRef.current) return;
        libRef.current = maplibregl;
        map = new maplibregl.Map({
          container: containerRef.current,
          style: STYLE_URL,
          center: cameraRef.current.center,
          zoom: cameraRef.current.zoom,
          attributionControl: { compact: true },
          cooperativeGestures: false,
          interactive: initialView.interactive,
        });
        const created = map;
        if (initialView.showControls && initialView.interactive) {
          created.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
        }
        created.on('style.load', () => {
          brightenBaseMap(created);
          applyFog(created, () => fogRef.current);
        });
        created.on('click', () => onSelectRef.current(null));
        const emitViewport = () => {
          const b = created.getBounds();
          const c = created.getCenter();
          onMoveEndRef.current?.({
            center: { lat: c.lat, lng: c.lng },
            zoom: created.getZoom(),
            bounds: { north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() },
          });
        };
        created.on('load', emitViewport);
        created.on('moveend', emitViewport);
        mapRef.current = created;
        const pending = pendingMoveRef.current;
        pendingMoveRef.current = null;
        pending?.(created, maplibregl);
        setMapReady((n) => n + 1);
      })
      .catch(() => {
        // Offline or a stale deploy: the muted map background stays, the rest of the screen works.
      });
    return () => {
      cancelled = true;
      if (!map) return;
      cameraRef.current = { center: map.getCenter().toArray(), zoom: map.getZoom() };
      map.remove();
      mapRef.current = null;
      markerStore.clear();
      clusterStore.clear();
      userMarkerRef.current = null;
    };
  }, [initialView]);

  // Sync markers
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = libRef.current;
    if (!map || !maplibregl) return;
    const existing = markerRefs.current;
    // A place that hosts retreats is drawn as a retreat pin or as its own category, under one id.
    const nextKinds = new Map(markers.map((m) => [m.id, m.category]));
    for (const [id, entry] of existing) {
      if (nextKinds.get(id) !== entry.category) {
        entry.marker.remove();
        existing.delete(id);
      }
    }
    for (const m of markers) {
      const known = existing.get(m.id);
      if (known) {
        // Retreat pins move aside when a place pin loads at the same spot.
        const at = known.marker.getLngLat();
        if (at.lng !== m.lng || at.lat !== m.lat) known.marker.setLngLat([m.lng, m.lat]);
        continue;
      }
      const { root, button } = buildPin(m.category, m.name);
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectRef.current(m.id);
      });
      // The tail's tip sits 2 px above the element's bottom edge.
      const marker = new maplibregl.Marker({ element: root, anchor: 'bottom', offset: [0, 2] })
        .setLngLat([m.lng, m.lat])
        .addTo(map);
      existing.set(m.id, { marker, el: root, button, category: m.category });
    }
  }, [markers, mapReady]);

  // Scratch map fog.
  useEffect(() => {
    const map = mapRef.current;
    if (map) applyFog(map, () => fogRef.current);
  }, [fog, mapReady]);

  // Sync city clusters (zoomed-out overview).
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = libRef.current;
    if (!map || !maplibregl) return;
    const existing = clusterRefs.current;
    const next = clusters ?? [];
    const nextIds = new Set(next.map((c) => c.id));
    for (const [id, marker] of existing) {
      if (!nextIds.has(id)) {
        marker.remove();
        existing.delete(id);
      }
    }
    for (const c of next) {
      if (existing.has(c.id)) continue;
      const el = buildCluster(c);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onClusterPressRef.current?.(c);
      });
      const marker = new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, -clusterSize(c.count) / 2] })
        .setLngLat([c.lng, c.lat])
        .addTo(map);
      existing.set(c.id, marker);
    }
  }, [clusters, mapReady]);

  // Selected and own-review state. Runs after the marker sync above, so pins created in the
  // same commit get the classes too; iterating `markers` makes that dependency explicit.
  useEffect(() => {
    const store = markerRefs.current;
    for (const m of markers) {
      const entry = store.get(m.id);
      if (!entry) continue;
      entry.el.classList.toggle('cs-marker--selected', m.id === selectedId);
      entry.el.classList.toggle('cs-marker--reviewed', m.mine === 'reviewed');
      entry.el.classList.toggle('cs-marker--photo-only', m.mine === 'photoOnly');
      entry.el.classList.toggle('cs-marker--photos', m.mine === 'photos');
      entry.el.classList.toggle('cs-marker--forbidden', Boolean(m.forbidden || m.dormant));
      entry.button.setAttribute('aria-label', pinLabel(m));
      const count = entry.button.querySelector('.cs-pin__count');
      if (count) count.textContent = pinCountLabel(m.count) ?? '';
    }
  }, [selectedId, markers, mapReady]);

  // User location
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = libRef.current;
    if (!map || !maplibregl) return;
    if (!userLocation) {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      return;
    }
    if (!userMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'cs-user';
      el.setAttribute('aria-label', 'Your location');
      userMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat([userLocation.lng, userLocation.lat]).addTo(map);
    } else {
      userMarkerRef.current.setLngLat([userLocation.lng, userLocation.lat]);
    }
  }, [userLocation, mapReady]);

  // Resize when the container changes size (sidebar layouts).
  useEffect(() => {
    const el = containerRef.current;
    const map = mapRef.current;
    if (!el || !map || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [mapReady]);

  useImperativeHandle(ref, () => {
    // Camera moves asked for while MapLibre is still loading run once the map exists; the latest one wins.
    const withMap = (move: (map: MapLibre.Map, maplibregl: typeof MapLibre) => void) => {
      const map = mapRef.current;
      const maplibregl = libRef.current;
      if (map && maplibregl) move(map, maplibregl);
      else pendingMoveRef.current = move;
    };
    return {
      flyTo: (target, nextZoom, offsetY = 0) =>
        withMap((map) =>
          map.easeTo({
            center: [target.lng, target.lat],
            zoom: nextZoom ?? Math.max(map.getZoom(), 14),
            offset: [0, -offsetY],
            duration: 600,
          }),
        ),
      fitMarkers: (padding = { top: 80, right: 40, bottom: 160, left: 40 }) =>
        withMap((map, maplibregl) => {
          const ms = markersRef.current;
          if (ms.length === 0) return;
          if (ms.length === 1) {
            map.easeTo({ center: [ms[0]!.lng, ms[0]!.lat], zoom: 15, duration: 500 });
            return;
          }
          const bounds = new maplibregl.LngLatBounds();
          for (const m of ms) bounds.extend([m.lng, m.lat]);
          map.fitBounds(bounds, { padding, maxZoom: 16, duration: 600 });
        }),
      fitBounds: (b, padding = { top: 160, right: 40, bottom: 140, left: 40 }, maxZoom = 13) =>
        withMap((map) =>
          map.fitBounds(
            [
              [b.west, b.south],
              [b.east, b.north],
            ],
            { padding, maxZoom, duration: 800 },
          ),
        ),
    };
  }, []);

  return (
    <View style={[styles.wrap, style]}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
    </View>
  );
});

const styles = StyleSheet.create({
  // No flex: 1 here. On web it sets flex-basis 0, which beats a caller's fixed height and collapses
  // the map to 0 px inside a ScrollView. Callers size the map through `style`.
  wrap: {
    overflow: 'hidden',
    backgroundColor: colors.bgMuted,
  },
});

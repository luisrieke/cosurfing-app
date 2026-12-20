import * as maplibregl from 'maplibre-gl';

// MapLibre resolves its worker relative to `import.meta.url`, which Metro does not provide, and a
// stylesheet imported here would be hoisted into index.html and block every first paint. Both are
// copied into `public/` by scripts/copy-maplibre-assets.mjs (postinstall) and served from the site root.
const version = encodeURIComponent(maplibregl.getVersion());
maplibregl.setWorkerUrl(`/maplibre-gl-worker.mjs?v=${version}`);

const CSS_ID = 'maplibre-gl-css';

/** Resolves once MapLibre's stylesheet is applied, so controls and markers never render unstyled. */
function loadCss(): Promise<void> {
  return new Promise((resolve) => {
    const existing = document.getElementById(CSS_ID) as HTMLLinkElement | null;
    if (existing?.sheet) return resolve();
    const link = existing ?? document.createElement('link');
    link.addEventListener('load', () => resolve(), { once: true });
    // A missing stylesheet only costs looks; the map still works.
    link.addEventListener('error', () => resolve(), { once: true });
    if (!existing) {
      link.id = CSS_ID;
      link.rel = 'stylesheet';
      link.href = `/maplibre-gl.css?v=${version}`;
      document.head.appendChild(link);
    }
  });
}

export const ready = loadCss().then(() => maplibregl);

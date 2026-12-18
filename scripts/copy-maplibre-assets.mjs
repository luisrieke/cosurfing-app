// Copies the MapLibre worker bundle and stylesheet into `public/` so the web build can serve them
// from the site root. MapLibre normally resolves the worker next to its own module via
// `import.meta.url`, which Metro does not support. The stylesheet is linked only when a map loads
// (src/components/map/maplibre.ts), so it does not block the first paint of every page.
// Runs on postinstall and before `expo export`.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const files = ['maplibre-gl-worker.mjs', 'maplibre-gl.css'];

for (const file of files) {
  const source = resolve(root, 'node_modules/maplibre-gl/dist', file);
  const target = resolve(root, 'public', file);
  if (!existsSync(source)) {
    console.error(`[copy-maplibre-assets] missing ${source}. Run npm install first.`);
    process.exit(1);
  }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  console.log(`[copy-maplibre-assets] public/${file} updated`);
}

/**
 * Lucide icons (ISC License, https://lucide.dev) that Feather does not have. 24×24 viewBox, drawn
 * with a 2 px round stroke like Feather. Used by Icon (react-native-svg) and the web map pins.
 */
export type LucideShape =
  | { type: 'path'; d: string }
  | { type: 'rect'; x: number; y: number; width: number; height: number; rx: number };

export const LUCIDE_ICONS = {
  mountain: [{ type: 'path', d: 'm8 3 4 8 5-5 5 15H2L8 3z' }],
  hotel: [
    { type: 'path', d: 'M10 22v-6.57' },
    { type: 'path', d: 'M12 11h.01' },
    { type: 'path', d: 'M12 7h.01' },
    { type: 'path', d: 'M14 15.43V22' },
    { type: 'path', d: 'M15 16a5 5 0 0 0-6 0' },
    { type: 'path', d: 'M16 11h.01' },
    { type: 'path', d: 'M16 7h.01' },
    { type: 'path', d: 'M8 11h.01' },
    { type: 'path', d: 'M8 7h.01' },
    { type: 'rect', x: 4, y: 2, width: 16, height: 20, rx: 2 },
  ],
} satisfies Record<string, LucideShape[]>;

export type LucideName = keyof typeof LUCIDE_ICONS;

export function isLucideName(name: string): name is LucideName {
  return name in LUCIDE_ICONS;
}

/** The icon as inner SVG markup, for pins drawn as SVG strings. */
export function lucideSvgMarkup(name: LucideName): string {
  return (LUCIDE_ICONS[name] as LucideShape[])
    .map((s) =>
      s.type === 'path'
        ? `<path d="${s.d}"></path>`
        : `<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" rx="${s.rx}"></rect>`,
    )
    .join('');
}

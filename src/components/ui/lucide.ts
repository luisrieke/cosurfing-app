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
  flame: [
    {
      type: 'path',
      d: 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z',
    },
  ],
  trophy: [
    { type: 'path', d: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6' },
    { type: 'path', d: 'M18 9h1.5a2.5 2.5 0 0 0 0-5H18' },
    { type: 'path', d: 'M4 22h16' },
    { type: 'path', d: 'M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22' },
    { type: 'path', d: 'M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22' },
    { type: 'path', d: 'M18 2H6v7a6 6 0 0 0 12 0V2Z' },
  ],
  'qr-code': [
    { type: 'rect', x: 3, y: 3, width: 5, height: 5, rx: 1 },
    { type: 'rect', x: 16, y: 3, width: 5, height: 5, rx: 1 },
    { type: 'rect', x: 3, y: 16, width: 5, height: 5, rx: 1 },
    { type: 'path', d: 'M21 16h-3a2 2 0 0 0-2 2v3' },
    { type: 'path', d: 'M21 21v.01' },
    { type: 'path', d: 'M12 7v3a2 2 0 0 1-2 2H7' },
    { type: 'path', d: 'M3 12h.01' },
    { type: 'path', d: 'M12 3h.01' },
    { type: 'path', d: 'M12 16v.01' },
    { type: 'path', d: 'M16 12h1' },
    { type: 'path', d: 'M21 12v.01' },
    { type: 'path', d: 'M12 21v-1' },
  ],
  wine: [
    { type: 'path', d: 'M8 22h8' },
    { type: 'path', d: 'M7 10h10' },
    { type: 'path', d: 'M12 15v7' },
    { type: 'path', d: 'M12 15a5 5 0 0 0 5-5c0-2-.5-4-2-8H9c-1.5 4-2 6-2 8a5 5 0 0 0 5 5Z' },
  ],
  utensils: [
    { type: 'path', d: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2' },
    { type: 'path', d: 'M7 2v20' },
    { type: 'path', d: 'M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7' },
  ],
  croissant: [
    { type: 'path', d: 'M10.2 18H4.774a1.5 1.5 0 0 1-1.352-.97 11 11 0 0 1 .132-6.487' },
    { type: 'path', d: 'M18 10.2V4.774a1.5 1.5 0 0 0-.97-1.352 11 11 0 0 0-6.486.132' },
    { type: 'path', d: 'M18 5a4 3 0 0 1 4 3 2 2 0 0 1-2 2 10 10 0 0 0-5.139 1.42' },
    { type: 'path', d: 'M5 18a3 4 0 0 0 3 4 2 2 0 0 0 2-2 10 10 0 0 1 1.42-5.14' },
    { type: 'path', d: 'M8.709 2.554a10 10 0 0 0-6.155 6.155 1.5 1.5 0 0 0 .676 1.626l9.807 5.42a2 2 0 0 0 2.718-2.718l-5.42-9.807a1.5 1.5 0 0 0-1.626-.676' },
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

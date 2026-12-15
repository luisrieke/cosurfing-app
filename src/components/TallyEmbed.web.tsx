import { createElement, useEffect } from 'react';

import { tallyEmbedUrl } from '@/lib/tally';

const SCRIPT_SRC = 'https://tally.so/widgets/embed.js';

declare global {
  interface Window {
    Tally?: { loadEmbeds: () => void };
  }
}

function loadEmbeds() {
  if (window.Tally) {
    window.Tally.loadEmbeds();
    return;
  }
  let script = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
  if (!script) {
    script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    document.body.appendChild(script);
  }
  script.addEventListener('load', () => window.Tally?.loadEmbeds(), { once: true });
}

/**
 * A Tally form inside the page, on the page background. Tally's embed script sets `src` from
 * `data-tally-src` and grows the iframe with the form, so the page scrolls instead of the frame.
 */
export function TallyEmbed({ url, title }: { url: string; title: string }) {
  const src = tallyEmbedUrl(url);

  useEffect(() => {
    loadEmbeds();
  }, [src]);

  return createElement('iframe', {
    key: src,
    'data-tally-src': src,
    width: '100%',
    height: 520,
    title,
    // Tally pads the form by 10px on each side; the negative margin lines it up with the page content.
    style: { border: 0, margin: '0 -10px', display: 'block', width: 'calc(100% + 20px)', minHeight: 520, background: 'transparent' },
  });
}

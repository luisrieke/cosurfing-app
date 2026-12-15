import { useEffect, useState, type ReactNode } from 'react';
import { SafeAreaInsetsContext, type EdgeInsets } from 'react-native-safe-area-context';

const ZERO: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

function readInsets(probe: HTMLElement): EdgeInsets {
  const style = window.getComputedStyle(probe);
  return {
    top: parseFloat(style.paddingTop) || 0,
    right: parseFloat(style.paddingRight) || 0,
    bottom: parseFloat(style.paddingBottom) || 0,
    left: parseFloat(style.paddingLeft) || 0,
  };
}

function same(a: EdgeInsets, b: EdgeInsets) {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}

/**
 * Web only. The provider's own insets are `env(safe-area-inset-*)` minus the provider's on-screen rect, so
 * whenever iOS Safari shifts the page (keyboard, toolbar collapse, rubber band) during a resize, that shift
 * becomes a top or bottom inset and sticks, pushing the floating header into the middle of the screen.
 * The app always fills the viewport, so the plain window insets are the correct values.
 */
export function WebSafeAreaInsets({ children }: { children: ReactNode }) {
  const [insets, setInsets] = useState<EdgeInsets>(ZERO);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const probe = document.createElement('div');
    Object.assign(probe.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '0',
      height: '0',
      visibility: 'hidden',
      pointerEvents: 'none',
      paddingTop: 'env(safe-area-inset-top)',
      paddingRight: 'env(safe-area-inset-right)',
      paddingBottom: 'env(safe-area-inset-bottom)',
      paddingLeft: 'env(safe-area-inset-left)',
    });
    document.body.appendChild(probe);

    const update = () => {
      const next = readInsets(probe);
      setInsets((current) => (same(current, next) ? current : next));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
      probe.remove();
    };
  }, []);

  return <SafeAreaInsetsContext.Provider value={insets}>{children}</SafeAreaInsetsContext.Provider>;
}

import { useEffect, useState } from 'react';

/**
 * True when the primary pointer is coarse (a finger on a phone or tablet).
 * Used to switch the session toolbar to its compact, icon-only form.
 *
 * The value comes from `matchMedia`, so it follows the device, not the window
 * size: a narrow desktop window still gets the labelled toolbar.
 */
export function useCoarsePointer(): boolean {
  const query = '(pointer: coarse)';
  const [coarse, setCoarse] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = () => setCoarse(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return coarse;
}

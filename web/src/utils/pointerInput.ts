// Pure helpers for touch/pointer input on the remote screen.
//
// Kept free of DOM/React so the coordinate maths and mode persistence can be
// unit-tested in plain Node/jsdom. RemoteScreen.tsx owns the event wiring.

export type PointerMode = 'trackpad' | 'direct';

export const POINTER_MODE_KEY = 'rclient_pointer_mode';
export const DEFAULT_POINTER_MODE: PointerMode = 'trackpad';

const POINTER_MODES: readonly PointerMode[] = ['trackpad', 'direct'];

/** Stored pointer mode; anything unknown or missing means trackpad. */
export function readPointerMode(
  storage: Pick<Storage, 'getItem'> = localStorage,
): PointerMode {
  let raw: string | null;
  try {
    raw = storage.getItem(POINTER_MODE_KEY);
  } catch {
    return DEFAULT_POINTER_MODE;
  }
  return (POINTER_MODES as readonly string[]).includes(raw ?? '')
    ? (raw as PointerMode)
    : DEFAULT_POINTER_MODE;
}

export function writePointerMode(
  mode: PointerMode,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  try {
    storage.setItem(POINTER_MODE_KEY, mode);
  } catch {
    // Storage can throw (sandboxed iframe); the in-memory choice still works.
  }
}

export interface RemotePoint {
  x: number;
  y: number;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Map a client (CSS pixel) position to a remote pixel coordinate.
 * Returns null when the remote size or rect is unusable.
 */
export function clientToRemote(
  clientX: number,
  clientY: number,
  rect: RectLike,
  remoteWidth: number,
  remoteHeight: number,
): RemotePoint | null {
  if (remoteWidth <= 0 || remoteHeight <= 0 || rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  return {
    x: Math.round((clientX - rect.left) * (remoteWidth / rect.width)),
    y: Math.round((clientY - rect.top) * (remoteHeight / rect.height)),
  };
}

/** Clamp a remote coordinate to the screen bounds. */
export function clampToRemote(
  point: RemotePoint,
  remoteWidth: number,
  remoteHeight: number,
): RemotePoint {
  const maxX = Math.max(0, remoteWidth - 1);
  const maxY = Math.max(0, remoteHeight - 1);
  return {
    x: Math.min(maxX, Math.max(0, Math.round(point.x))),
    y: Math.min(maxY, Math.max(0, Math.round(point.y))),
  };
}

/**
 * Where the trackpad cursor lands after a relative drag: start from the cursor
 * position captured on pointer-down and add the finger movement scaled to
 * remote pixels.
 */
export function trackpadCursorPosition(
  originClientX: number,
  originClientY: number,
  clientX: number,
  clientY: number,
  originCursor: RemotePoint,
  rect: RectLike,
  remoteWidth: number,
  remoteHeight: number,
): RemotePoint {
  if (remoteWidth <= 0 || remoteHeight <= 0 || rect.width <= 0 || rect.height <= 0) {
    return clampToRemote(originCursor, remoteWidth, remoteHeight);
  }
  const scaleX = remoteWidth / rect.width;
  const scaleY = remoteHeight / rect.height;
  return clampToRemote(
    {
      x: originCursor.x + (clientX - originClientX) * scaleX,
      y: originCursor.y + (clientY - originClientY) * scaleY,
    },
    remoteWidth,
    remoteHeight,
  );
}

/** Center of the remote screen, used as the initial cursor position. */
export function remoteCenter(remoteWidth: number, remoteHeight: number): RemotePoint {
  return {
    x: Math.max(0, Math.round(remoteWidth / 2)),
    y: Math.max(0, Math.round(remoteHeight / 2)),
  };
}

/**
 * True when the pointer moved far enough to count as a drag (not a tap /
 * long-press). In client (CSS) pixels.
 */
export const TAP_MOVE_THRESHOLD_PX = 10;

/** How long a stationary touch must be held to become a right click. */
export const LONG_PRESS_MS = 400;

/**
 * Two-finger scroll: convert a pixel delta into wheel steps. The gateway's
 * wheel message uses +/-1 per notch (see RemoteScreen's wheel handler), so we
 * accumulate until a whole step is earned.
 */
export const SCROLL_PIXELS_PER_STEP = 30;

export function wheelStepsFromDelta(
  accumulatedPx: number,
  pixelsPerStep: number = SCROLL_PIXELS_PER_STEP,
): { steps: number; remainder: number } {
  if (pixelsPerStep <= 0) return { steps: 0, remainder: accumulatedPx };
  const steps = Math.trunc(accumulatedPx / pixelsPerStep);
  return { steps, remainder: accumulatedPx - steps * pixelsPerStep };
}

// ----- Keyboard input helpers -----

/**
 * Map KeyboardEvent.key to RustDesk control_key string.
 * Returns null if the key is printable (should be sent as unicode instead).
 */
export function keyToControlKey(key: string): string | null {
  const keyMap: Record<string, string> = {
    Enter: 'Return',
    Backspace: 'BackSpace',
    Tab: 'Tab',
    Escape: 'Escape',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    ' ': 'space',
    Insert: 'Insert',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    PageUp: 'Page_Up',
    PageDown: 'Page_Down',
    F1: 'F1',
    F2: 'F2',
    F3: 'F3',
    F4: 'F4',
    F5: 'F5',
    F6: 'F6',
    F7: 'F7',
    F8: 'F8',
    F9: 'F9',
    F10: 'F10',
    F11: 'F11',
    F12: 'F12',
  };
  return keyMap[key] ?? null;
}

/** One-shot modifier state for the modifier row. */
export interface OneShot {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

/** Create an empty one-shot state. */
export function emptyOneShot(): OneShot {
  return { ctrl: false, alt: false, shift: false, meta: false };
}

/**
 * Arm a one-shot modifier. Used by modifier row buttons.
 * Returns a new OneShot object with the modifier set.
 */
export function armModifier(state: OneShot, key: keyof OneShot): OneShot {
  return { ...state, [key]: true };
}

/**
 * Clear all one-shot modifiers after a key is sent.
 * Used after sending a key that consumed the armed modifier.
 */
export function clearOneShot(): OneShot {
  return emptyOneShot();
}

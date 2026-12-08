import { describe, it, expect, beforeEach } from 'vitest';
import {
  POINTER_MODE_KEY,
  DEFAULT_POINTER_MODE,
  readPointerMode,
  writePointerMode,
  clientToRemote,
  clampToRemote,
  trackpadCursorPosition,
  remoteCenter,
  wheelStepsFromDelta,
  keyToControlKey,
  emptyOneShot,
  armModifier,
  clearOneShot,
} from './pointerInput';

describe('pointer mode persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults to trackpad when nothing is stored', () => {
    expect(DEFAULT_POINTER_MODE).toBe('trackpad');
    expect(readPointerMode()).toBe('trackpad');
  });

  it('round-trips direct and trackpad under rclient_pointer_mode', () => {
    writePointerMode('direct');
    expect(localStorage.getItem(POINTER_MODE_KEY)).toBe('direct');
    expect(readPointerMode()).toBe('direct');

    writePointerMode('trackpad');
    expect(localStorage.getItem(POINTER_MODE_KEY)).toBe('trackpad');
    expect(readPointerMode()).toBe('trackpad');
  });

  it('treats an unknown stored value as trackpad', () => {
    localStorage.setItem(POINTER_MODE_KEY, 'joystick');
    expect(readPointerMode()).toBe('trackpad');
  });

  it('falls back to trackpad when getItem throws', () => {
    const throwing = {
      getItem(): string | null {
        throw new DOMException('blocked', 'SecurityError');
      },
    };
    expect(readPointerMode(throwing)).toBe('trackpad');
  });
});

describe('clientToRemote', () => {
  const rect = { left: 100, top: 50, width: 800, height: 400 };

  it('maps a point inside the canvas to a remote coordinate', () => {
    // Middle of the canvas -> middle of a 1920x1080 screen.
    expect(clientToRemote(500, 250, rect, 1920, 1080)).toEqual({ x: 960, y: 540 });
  });

  it('maps the top-left corner to (0, 0)', () => {
    expect(clientToRemote(100, 50, rect, 1920, 1080)).toEqual({ x: 0, y: 0 });
  });

  it('scales non-uniformly when the canvas is letterboxed differently per axis', () => {
    // x is half-way (400px into 800px) -> 960 on 1920; y is a quarter -> 270 on 1080.
    expect(clientToRemote(500, 150, rect, 1920, 1080)).toEqual({ x: 960, y: 270 });
  });

  it('returns null when sizes are unusable', () => {
    expect(clientToRemote(500, 250, rect, 0, 1080)).toBeNull();
    expect(clientToRemote(500, 250, rect, 1920, 0)).toBeNull();
    expect(clientToRemote(500, 250, { ...rect, width: 0 }, 1920, 1080)).toBeNull();
  });
});

describe('clampToRemote', () => {
  it('clamps to the last valid pixel (size-1)', () => {
    expect(clampToRemote({ x: 2000, y: -5 }, 1920, 1080)).toEqual({ x: 1919, y: 0 });
  });

  it('rounds fractional coordinates before clamping', () => {
    expect(clampToRemote({ x: 10.6, y: 20.2 }, 1920, 1080)).toEqual({ x: 11, y: 20 });
  });
});

describe('trackpadCursorPosition', () => {
  const rect = { left: 0, top: 0, width: 800, height: 400 };
  const remote = { w: 1600, h: 800 }; // 2 remote px per CSS px

  it('moves the cursor by the finger delta scaled to remote pixels', () => {
    // Finger moves +50px right, +25px down => +100,+50 remote.
    const pos = trackpadCursorPosition(100, 100, 150, 125, { x: 300, y: 300 }, rect, remote.w, remote.h);
    expect(pos).toEqual({ x: 400, y: 350 });
  });

  it('keeps the cursor put when the finger does not move (tap)', () => {
    const pos = trackpadCursorPosition(100, 100, 100, 100, { x: 300, y: 300 }, rect, remote.w, remote.h);
    expect(pos).toEqual({ x: 300, y: 300 });
  });

  it('clamps to the screen edge instead of escaping', () => {
    const pos = trackpadCursorPosition(100, 100, 900, 900, { x: 1500, y: 700 }, rect, remote.w, remote.h);
    expect(pos).toEqual({ x: 1599, y: 799 });
  });

  it('clamps the top-left edge too', () => {
    const pos = trackpadCursorPosition(100, 100, -500, -500, { x: 10, y: 10 }, rect, remote.w, remote.h);
    expect(pos).toEqual({ x: 0, y: 0 });
  });
});

describe('remoteCenter', () => {
  it('returns the middle of the remote screen', () => {
    expect(remoteCenter(1920, 1080)).toEqual({ x: 960, y: 540 });
  });
});

describe('wheelStepsFromDelta', () => {
  it('emits a step once the accumulated delta crosses the threshold', () => {
    expect(wheelStepsFromDelta(10, 30)).toEqual({ steps: 0, remainder: 10 });
    expect(wheelStepsFromDelta(30, 30)).toEqual({ steps: 1, remainder: 0 });
    expect(wheelStepsFromDelta(75, 30)).toEqual({ steps: 2, remainder: 15 });
  });

  it('preserves direction (negative delta)', () => {
    expect(wheelStepsFromDelta(-65, 30)).toEqual({ steps: -2, remainder: -5 });
  });

  it('never throws on a zero threshold', () => {
    expect(wheelStepsFromDelta(50, 0)).toEqual({ steps: 0, remainder: 50 });
  });
});

describe('keyboard helpers', () => {
  describe('keyToControlKey', () => {
    it('maps special keys to control_key values', () => {
      expect(keyToControlKey('Enter')).toBe('Return');
      expect(keyToControlKey('Backspace')).toBe('BackSpace');
      expect(keyToControlKey('Tab')).toBe('Tab');
      expect(keyToControlKey('Escape')).toBe('Escape');
      expect(keyToControlKey('ArrowUp')).toBe('Up');
      expect(keyToControlKey('ArrowDown')).toBe('Down');
      expect(keyToControlKey('ArrowLeft')).toBe('Left');
      expect(keyToControlKey('ArrowRight')).toBe('Right');
    });

    it('returns null for printable keys', () => {
      expect(keyToControlKey('a')).toBeNull();
      expect(keyToControlKey('A')).toBeNull();
      expect(keyToControlKey('1')).toBeNull();
      expect(keyToControlKey('!')).toBeNull();
    });

    it('handles space key', () => {
      expect(keyToControlKey(' ')).toBe('space');
    });
  });

  describe('one-shot modifier state', () => {
    it('emptyOneShot creates all-false state', () => {
      expect(emptyOneShot()).toEqual({
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      });
    });

    it('armModifier sets one modifier without affecting others', () => {
      const state = emptyOneShot();
      const armed = armModifier(state, 'ctrl');
      expect(armed).toEqual({
        ctrl: true,
        alt: false,
        shift: false,
        meta: false,
      });
      // Original is unchanged
      expect(state.ctrl).toBe(false);
    });

    it('clearOneShot resets all modifiers', () => {
      expect(clearOneShot()).toEqual({
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      });
    });
  });
});

describe('emoji handling (codePointAt vs charCodeAt)', () => {
  it('codePointAt handles emoji correctly (not just the surrogate pair)', () => {
    const emoji = '😀'; // U+1F600
    // charCodeAt only gets the first surrogate (incorrect for emoji)
    const wrongCodeUnit = emoji.charCodeAt(0);
    // codePointAt gets the full code point (correct)
    const correctCodePoint = emoji.codePointAt(0);
    
    // charCodeAt returns 55357 (first surrogate), which is wrong
    expect(wrongCodeUnit).toBe(55357);
    // codePointAt returns 128512 (the actual emoji code point), which is correct
    expect(correctCodePoint).toBe(128512);
    
    // The fix: use codePointAt(0) when sending unicode characters
  });
});

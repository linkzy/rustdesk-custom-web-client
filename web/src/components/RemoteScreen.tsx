import { useCallback, useEffect, useRef, useState } from 'react';
import { VideoFrameDecoder } from '../video/decoder';
import { OpusAudioPlayer } from '../video/audio';
import type { GatewayControls, GatewayState } from '../hooks/useGateway';
import { ModifierRow } from './ModifierRow';
import { useI18n } from '../i18n';
import {
  type PointerMode,
  type RemotePoint,
  clientToRemote,
  remoteCenter,
  trackpadCursorPosition,
  wheelStepsFromDelta,
  TAP_MOVE_THRESHOLD_PX,
  LONG_PRESS_MS,
  SCROLL_PIXELS_PER_STEP,
  keyToControlKey,
  emptyOneShot,
  clearOneShot,
  type OneShot,
} from '../utils/pointerInput';
import styles from './RemoteScreen.module.css';

const CODEC_AUDIO = 5;

interface RemoteScreenProps {
  state: GatewayState;
  controls: GatewayControls;
  onLog?: (msg: string) => void;
  fitToWindow?: boolean;
  pointerMode?: PointerMode;
  keyboardOpen?: boolean;
}

export function RemoteScreen({
  state,
  controls,
  onLog,
  fitToWindow = true,
  pointerMode = 'trackpad',
  keyboardOpen = false,
}: RemoteScreenProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hiddenInputRef = useRef<HTMLTextAreaElement>(null);
  const decoderRef = useRef<VideoFrameDecoder | null>(null);
  const audioRef = useRef<OpusAudioPlayer | null>(null);

  // Stable refs so all effects run once but always see latest values. They are
  // synced after each render (never during it) so the listeners see fresh data.
  const controlsRef = useRef(controls);
  const stateRef = useRef(state);
  const onLogRef = useRef(onLog);
  const pointerModeRef = useRef<PointerMode>(pointerMode);
  const keyboardOpenRef = useRef(keyboardOpen);
  useEffect(() => {
    controlsRef.current = controls;
    stateRef.current = state;
    onLogRef.current = onLog;
    pointerModeRef.current = pointerMode;
    keyboardOpenRef.current = keyboardOpen;
  });


  // Trackpad cursor: kept in state for rendering and in a ref for event handlers.
  const [cursor, setCursor] = useState<RemotePoint>({ x: 0, y: 0 });
  const cursorRef = useRef<RemotePoint>({ x: 0, y: 0 });
  const setCursorBoth = (next: RemotePoint) => {
    cursorRef.current = next;
    setCursor(next);
  };

  // One-shot modifiers for the modifier row (Ctrl, Alt, Shift armed for next key)
  const [oneShot, setOneShot] = useState<OneShot>(emptyOneShot());

  // Place the cursor at the centre when the remote size first becomes known, and
  // clamp it if the remote resolution changes.
  useEffect(() => {
    const w = state.remoteWidth || 0;
    const h = state.remoteHeight || 0;
    if (w <= 0 || h <= 0) return;
    setCursor((prev) => {
      const next = prev.x === 0 && prev.y === 0 ? remoteCenter(w, h) : prev;
      const clamped = {
        x: Math.min(w - 1, Math.max(0, next.x)),
        y: Math.min(h - 1, Math.max(0, next.y)),
      };
      cursorRef.current = clamped;
      return clamped;
    });
  }, [state.remoteWidth, state.remoteHeight]);

  const log = (msg: string) => {
    console.log('[input]', msg);
    onLogRef.current?.(msg);
  };

  // Video + audio decoders â€” run once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const decoder = new VideoFrameDecoder(
      (frame) => {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
          canvas.width = frame.displayWidth;
          canvas.height = frame.displayHeight;
        }
        ctx.drawImage(frame, 0, 0);
      },
      (stats) => controlsRef.current.updateFrameStats(stats),
    );
    decoderRef.current = decoder;

    // Opus audio player. Only plays when the browser supports WebCodecs AudioDecoder.
    let audioLoggedFormat = false;
    const audio = new OpusAudioPlayer((st) => {
      if (st.streaming && st.sampleRate && !audioLoggedFormat) {
        audioLoggedFormat = true;
        controlsRef.current.addLog(`audio: ${st.sampleRate} Hz, ${st.channels} ch`);
      }
    });
    audioRef.current = audio;

    // Host announces the audio format (sample_rate/channels) via Misc.audio_format.
    controlsRef.current.onAudioFormat((fmt) => {
      audio.setFormat(fmt.sampleRate, fmt.channels);
    });

    // Binary frames from the gateway: marker byte 5 = Opus audio, otherwise video.
    controlsRef.current.onVideoFrame((data) => {
      const bytes = new Uint8Array(data);
      if (bytes.length > 0 && bytes[0] === CODEC_AUDIO) {
        audio.handleFrame(data);
        return;
      }
      decoder.handleFrame(data);
    });

    return () => {
      audio.stop();
      audioRef.current = null;
      decoder.close();
      decoderRef.current = null;
    };
  }, []);

  // All input: native DOM listeners, run once on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const toCoords = (clientX: number, clientY: number): RemotePoint | null => {
      const s = stateRef.current;
      return clientToRemote(clientX, clientY, canvas.getBoundingClientRect(), s.remoteWidth, s.remoteHeight);
    };

    const getMods = (e: MouseEvent | PointerEvent | KeyboardEvent | WheelEvent): string[] => {
      const m: string[] = [];
      if (e.ctrlKey) m.push('ctrl');
      if (e.altKey) m.push('alt');
      if (e.shiftKey) m.push('shift');
      if (e.metaKey) m.push('meta');
      return m;
    };

    // RustDesk mask = (button << 3) | event_type
    // event_type: 0=move, 1=down, 2=up, 3=wheel
    // button: 0x01=left, 0x02=right, 0x04=middle
    const MOUSE_TYPE_DOWN = 1;
    const MOUSE_TYPE_UP = 2;
    const MOUSE_TYPE_WHEEL = 3;
    const BUTTON_LEFT = 0x01;
    const BUTTON_RIGHT = 0x02;
    const BUTTON_MIDDLE = 0x04;
    // Map browser button index â†’ RustDesk button bit
    const BUTTON_MAP: Record<number, number> = { 0: BUTTON_LEFT, 1: BUTTON_MIDDLE, 2: BUTTON_RIGHT };

    const sendMouse = (x: number, y: number, mask: number, mods: string[] = []) => {
      controlsRef.current.sendMouse(x, y, mask, mods);
    };

    // ----- mouse (desktop) ---------------------------------------------------
    // Kept as mouse events for pointerType==='mouse' so desktop behaviour stays
    // identical. Touch/pen go through the pointer handlers below.
    //
    // After a touch, browsers emit a compatibility mouse sequence
    // (mousemove/mousedown/mouseup/click). Block the button events so a tap
    // does not produce a second down/up pair. Mousemove is harmless and leaving
    // it through avoids freezing a hybrid mouse for the whole guard window.
    // Note: this guard also suppresses a real mouse click on a touchscreen laptop
    // right after a touch. The alternative (not suppressing) causes a touch to send
    // both touch events and synthetic mouse events. The 800ms window is a trade-off.
    let lastTouchAt = 0;
    const isEmulatedMouseButton = () => Date.now() - lastTouchAt < 800;

    const onMouseDown = (e: MouseEvent) => {
      if (isEmulatedMouseButton()) return;
      e.preventDefault();
      const pt = toCoords(e.clientX, e.clientY);
      if (!pt) return;
      const btn = BUTTON_MAP[e.button] ?? BUTTON_LEFT;
      const mask = (btn << 3) | MOUSE_TYPE_DOWN;
      log(`mousedown btn=${e.button} mask=${mask} x=${pt.x} y=${pt.y}`);
      sendMouse(pt.x, pt.y, mask, getMods(e));
    };

    const onMouseMove = (e: MouseEvent) => {
      const pt = toCoords(e.clientX, e.clientY);
      if (!pt) return;
      sendMouse(pt.x, pt.y, 0, []); // mask=0 = move
    };

    // mouseup on document catches release even if pointer left the canvas
    const onMouseUp = (e: MouseEvent) => {
      if (isEmulatedMouseButton()) return;
      const pt = toCoords(e.clientX, e.clientY);
      if (!pt) return;
      const btn = BUTTON_MAP[e.button] ?? BUTTON_LEFT;
      const mask = (btn << 3) | MOUSE_TYPE_UP;
      log(`mouseup btn=${e.button} mask=${mask} x=${pt.x} y=${pt.y}`);
      sendMouse(pt.x, pt.y, mask, getMods(e));
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Browser deltaY: positive = scroll down. RustDesk y: positive = scroll up
      // (Windows MOUSEEVENTF_WHEEL convention). Invert to match.
      const scrollY = e.deltaY > 0 ? -1 : 1;
      sendMouse(0, scrollY, MOUSE_TYPE_WHEEL, getMods(e));
    };

    // ----- touch / pen (Pointer Events) --------------------------------------
    // One active single-finger gesture at a time. Two fingers => scroll.
    type TouchGesture = {
      pointerId: number;
      startClientX: number;
      startClientY: number;
      originCursor: RemotePoint; // trackpad: cursor at gesture start
      lastRemote: RemotePoint; // last position sent (direct) / current cursor
      moved: boolean;
      longPressTimer: ReturnType<typeof setTimeout> | null;
      longPressFired: boolean;
      buttonDown: boolean; // direct mode: left button is currently held
    };

    let gesture: TouchGesture | null = null;
    const activePointers = new Map<number, { x: number; y: number }>();
    let scrollAccumY = 0;
    let lastScrollCenter: { x: number; y: number } | null = null;
    let lastMoveSentPoint: RemotePoint | null = null;
    let pendingMove: { point: RemotePoint; mods: string[] } | null = null;
    let moveRaf: number | null = null;

    const clearLongPress = (g: TouchGesture | null) => {
      if (g?.longPressTimer) {
        clearTimeout(g.longPressTimer);
        g.longPressTimer = null;
      }
    };

    const flushMove = () => {
      moveRaf = null;
      if (!pendingMove) return;
      const { point, mods } = pendingMove;
      pendingMove = null;
      // Throttle: at most one move per animation frame, and only when the
      // rounded remote coordinate actually changed.
      if (lastMoveSentPoint && lastMoveSentPoint.x === point.x && lastMoveSentPoint.y === point.y) {
        return;
      }
      lastMoveSentPoint = point;
      sendMouse(point.x, point.y, 0, mods);
    };

    const scheduleMove = (point: RemotePoint, mods: string[]) => {
      pendingMove = { point, mods };
      if (moveRaf !== null) return;
      // requestAnimationFrame gives "one per animation frame" naturally.
      moveRaf = requestAnimationFrame(flushMove);
    };

    const cancelPendingMove = () => {
      if (moveRaf !== null) {
        cancelAnimationFrame(moveRaf);
        moveRaf = null;
      }
      pendingMove = null;
    };

    const isTwoFinger = () => activePointers.size >= 2;

    const twoFingerCenter = (): { x: number; y: number } | null => {
      if (activePointers.size < 2) return null;
      const pts = Array.from(activePointers.values()).slice(0, 2);
      return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return; // handled by mouse listeners
      lastTouchAt = Date.now();
      e.preventDefault();
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Second finger: cancel any single-finger gesture and switch to scroll.
      if (isTwoFinger()) {
        if (gesture) {
          clearLongPress(gesture);
          // If a direct-mode drag was already holding the button, release it.
          if (gesture.buttonDown) {
            const upPt = gesture.lastRemote;
            sendMouse(upPt.x, upPt.y, (BUTTON_LEFT << 3) | MOUSE_TYPE_UP, []);
            gesture.buttonDown = false;
          }
          cancelPendingMove();
          gesture = null;
        }
        scrollAccumY = 0;
        lastScrollCenter = twoFingerCenter();
        return;
      }

      // Primary finger starts a gesture.
      const pt = toCoords(e.clientX, e.clientY);
      const originCursor = cursorRef.current;
      const startPoint = pointerModeRef.current === 'direct'
        ? (pt ?? originCursor)
        : originCursor;

      lastMoveSentPoint = null;
      gesture = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originCursor,
        lastRemote: startPoint,
        moved: false,
        longPressTimer: null,
        longPressFired: false,
        buttonDown: false,
      };

      // Long-press => right click at the current cursor/point.
      gesture.longPressTimer = setTimeout(() => {
        if (!gesture || gesture.pointerId !== e.pointerId) return;
        if (gesture.moved || isTwoFinger()) return;
        gesture.longPressFired = true;
        gesture.longPressTimer = null;
        const p = gesture.lastRemote;
        log(`longpress right-click x=${p.x} y=${p.y}`);
        // Right click = down then up at the same point.
        sendMouse(p.x, p.y, (BUTTON_RIGHT << 3) | MOUSE_TYPE_DOWN, getMods(e));
        sendMouse(p.x, p.y, (BUTTON_RIGHT << 3) | MOUSE_TYPE_UP, getMods(e));
      }, LONG_PRESS_MS);

      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Not fatal (e.g. synthetic events in tests).
      }
    };

    // (pointer move is handled by onPointerMoveMerged below)

    const endGesture = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      lastTouchAt = Date.now();
      activePointers.delete(e.pointerId);

      // If we were in two-finger scroll, just wait until all fingers lift.
      if (!gesture) {
        if (activePointers.size < 2) {
          scrollAccumY = 0;
          lastScrollCenter = null;
        }
        return;
      }
      if (gesture.pointerId !== e.pointerId) return;

      clearLongPress(gesture);
      cancelPendingMove();

      const mode = pointerModeRef.current;

      if (gesture.longPressFired) {
        // Right click already sent on timer.
        gesture = null;
        return;
      }

      if (mode === 'direct') {
        const pt = toCoords(e.clientX, e.clientY) ?? gesture.lastRemote;
        if (gesture.moved && gesture.buttonDown) {
          // Finish drag: move to final point, then release.
          sendMouse(pt.x, pt.y, 0, getMods(e));
          sendMouse(pt.x, pt.y, (BUTTON_LEFT << 3) | MOUSE_TYPE_UP, getMods(e));
        } else if (!gesture.moved) {
          // Tap = click at tapped coordinate.
          log(`tap direct x=${pt.x} y=${pt.y}`);
          sendMouse(pt.x, pt.y, (BUTTON_LEFT << 3) | MOUSE_TYPE_DOWN, getMods(e));
          sendMouse(pt.x, pt.y, (BUTTON_LEFT << 3) | MOUSE_TYPE_UP, getMods(e));
        }
      } else {
        // Trackpad: tap clicks at the cursor (do not move cursor on tap).
        if (gesture.moved) {
          // Cursor already moved during drag; nothing else to send.
          // (No button was held in trackpad mode.)
          const finalPos = gesture.lastRemote;
          cursorRef.current = finalPos;
          setCursorBoth(finalPos);
        } else {
          const p = cursorRef.current;
          log(`tap trackpad x=${p.x} y=${p.y}`);
          sendMouse(p.x, p.y, (BUTTON_LEFT << 3) | MOUSE_TYPE_DOWN, getMods(e));
          sendMouse(p.x, p.y, (BUTTON_LEFT << 3) | MOUSE_TYPE_UP, getMods(e));
        }
      }

      gesture = null;
      lastMoveSentPoint = null;
    };

    // Single pointermove handler: two fingers => scroll, one finger => cursor/drag.
    const onPointerMoveMerged = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      if (!activePointers.has(e.pointerId)) return;
      lastTouchAt = Date.now();
      e.preventDefault();
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (isTwoFinger()) {
        // Cancel any single-finger gesture on transition.
        if (gesture) {
          clearLongPress(gesture);
          if (gesture.buttonDown) {
            const upPt = gesture.lastRemote;
            sendMouse(upPt.x, upPt.y, (BUTTON_LEFT << 3) | MOUSE_TYPE_UP, []);
            gesture.buttonDown = false;
          }
          cancelPendingMove();
          gesture = null;
        }

        const center = twoFingerCenter();
        if (!center) return;
        if (lastScrollCenter) {
          const dy = center.y - lastScrollCenter.y;
          // Finger moves up (dy < 0) => scroll up => RustDesk wheel y positive.
          scrollAccumY += -dy;
          const { steps, remainder } = wheelStepsFromDelta(scrollAccumY, SCROLL_PIXELS_PER_STEP);
          scrollAccumY = remainder;
          for (let i = 0; i < Math.abs(steps); i++) {
            const scrollY = steps > 0 ? 1 : -1;
            sendMouse(0, scrollY, MOUSE_TYPE_WHEEL, getMods(e));
          }
        }
        lastScrollCenter = center;
        return;
      }

      lastScrollCenter = null;
      // Single-finger move.
      if (!gesture || gesture.pointerId !== e.pointerId) return;
      if (gesture.longPressFired) return;

      const dx = e.clientX - gesture.startClientX;
      const dy = e.clientY - gesture.startClientY;
      const dist = Math.hypot(dx, dy);
      if (dist > TAP_MOVE_THRESHOLD_PX) {
        if (!gesture.moved) {
          gesture.moved = true;
          clearLongPress(gesture);
          if (pointerModeRef.current === 'direct') {
            const startPt = gesture.lastRemote;
            gesture.buttonDown = true;
            log(`touch drag start x=${startPt.x} y=${startPt.y}`);
            sendMouse(startPt.x, startPt.y, (BUTTON_LEFT << 3) | MOUSE_TYPE_DOWN, getMods(e));
          }
        }
      }

      if (!gesture.moved) return;

      const s = stateRef.current;
      if (pointerModeRef.current === 'direct') {
        const pt = toCoords(e.clientX, e.clientY);
        if (!pt) return;
        gesture.lastRemote = pt;
        scheduleMove(pt, getMods(e));
      } else {
        const next = trackpadCursorPosition(
          gesture.startClientX,
          gesture.startClientY,
          e.clientX,
          e.clientY,
          gesture.originCursor,
          canvas.getBoundingClientRect(),
          s.remoteWidth,
          s.remoteHeight,
        );
        gesture.lastRemote = next;
        setCursorBoth(next);
        scheduleMove(next, getMods(e));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      endGesture(e);
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      lastTouchAt = Date.now();
      activePointers.delete(e.pointerId);
      if (gesture && gesture.pointerId === e.pointerId) {
        clearLongPress(gesture);
        cancelPendingMove();
        if (gesture.buttonDown) {
          const upPt = gesture.lastRemote;
          sendMouse(upPt.x, upPt.y, (BUTTON_LEFT << 3) | MOUSE_TYPE_UP, []);
        }
        gesture = null;
      }
      if (activePointers.size < 2) {
        scrollAccumY = 0;
        lastScrollCenter = null;
      }
    };

    // Keyboard
    const onKeyDown = (e: KeyboardEvent) => {
      // Skip all events when keyboard is open: textarea handles them with oneShot modifiers
      if (keyboardOpenRef.current) return;
      
      e.preventDefault();
      log(`keydown key="${e.key}" keyCode=${e.keyCode}`);
      controlsRef.current.sendKey(true, e.key, e.keyCode, getMods(e));
    };

    const onKeyUp = (e: KeyboardEvent) => {
      // Skip all events when keyboard is open: textarea handles them with oneShot modifiers
      if (keyboardOpenRef.current) return;
      
      e.preventDefault();
      controlsRef.current.sendKey(false, e.key, e.keyCode, getMods(e));
    };

    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMoveMerged);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    return () => {
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMoveMerged);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      cancelPendingMove();
      clearLongPress(gesture);
    };
  }, []); // empty deps â€" refs provide latest values without re-running

  // Hidden input handling for mobile keyboard input (text, control keys, IME)
  // Keep armed modifiers in a ref so event listeners attach once and don't re-subscribe
  const oneShotRef = useRef<OneShot>(oneShot);
  useEffect(() => {
    oneShotRef.current = oneShot;
  }, [oneShot]);

  useEffect(() => {
    const input = hiddenInputRef.current;
    if (!input) return;

    let composing = false;
    let skipNextInput = false;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (composing) return; // Let IME handle composition
      
      const controlKey = keyToControlKey(e.key);
      if (controlKey) {
        // Control key: prevent default and send with armed modifiers
        e.preventDefault();
        const mods = oneShotRef.current;
        controlsRef.current.sendKey(true, controlKey, 0, [
          ...(mods.ctrl ? ['ctrl'] : []),
          ...(mods.alt ? ['alt'] : []),
          ...(mods.shift ? ['shift'] : []),
          ...(mods.meta ? ['meta'] : []),
        ]);
        // Clear one-shot modifiers after sending
        setOneShot(clearOneShot());
      }
      // For printable keys: don't preventDefault, let browser insert character
      // which triggers input event
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (composing) return;
      const controlKey = keyToControlKey(e.key);
      if (controlKey) {
        e.preventDefault();
        controlsRef.current.sendKey(false, controlKey, 0, []);
      }
    };

    const handleInput = (e: Event) => {
      if (composing) return; // Skip during IME composition
      if (skipNextInput) {
        skipNextInput = false;
        return;
      }
      const textEvent = e as InputEvent;
      const data = textEvent.data;
      if (data) {
        // Send each character as unicode with armed modifiers
        const mods = oneShotRef.current;
        const modsList = [
          ...(mods.ctrl ? ['ctrl'] : []),
          ...(mods.alt ? ['alt'] : []),
          ...(mods.shift ? ['shift'] : []),
          ...(mods.meta ? ['meta'] : []),
        ];
        for (const char of data) {
          const codePoint = char.codePointAt(0) ?? 0;
          controlsRef.current.sendKey(true, char, codePoint, modsList);
          controlsRef.current.sendKey(false, char, codePoint, modsList);
        }
        setOneShot(clearOneShot());
      }
      input.value = ''; // Clear after sending
    };

    const handleCompositionStart = () => {
      composing = true;
    };

    const handleCompositionEnd = (e: CompositionEvent) => {
      composing = false;
      e.preventDefault();
      skipNextInput = true; // Skip the next input event (browser will fire it with same text)
      // Send only the final composed string on compositionend
      const data = e.data;
      if (data) {
        const mods = oneShotRef.current;
        const modsList = [
          ...(mods.ctrl ? ['ctrl'] : []),
          ...(mods.alt ? ['alt'] : []),
          ...(mods.shift ? ['shift'] : []),
          ...(mods.meta ? ['meta'] : []),
        ];
        for (const char of data) {
          const codePoint = char.codePointAt(0) ?? 0;
          controlsRef.current.sendKey(true, char, codePoint, modsList);
          controlsRef.current.sendKey(false, char, codePoint, modsList);
        }
        setOneShot(clearOneShot());
      }
      input.value = ''; // Clear after sending
    };

    if (keyboardOpen) {
      input.addEventListener('keydown', handleKeyDown);
      input.addEventListener('keyup', handleKeyUp);
      input.addEventListener('input', handleInput);
      input.addEventListener('compositionstart', handleCompositionStart);
      input.addEventListener('compositionend', handleCompositionEnd);
      input.focus();
    }

    return () => {
      input.removeEventListener('keydown', handleKeyDown);
      input.removeEventListener('keyup', handleKeyUp);
      input.removeEventListener('input', handleInput);
      input.removeEventListener('compositionstart', handleCompositionStart);
      input.removeEventListener('compositionend', handleCompositionEnd);
    };
  }, [keyboardOpen]); // Only re-subscribe on keyboardOpen change, not oneShot

  // Handler for special keys from modifier row (Esc, Tab, arrows)
  const handleSpecialKey = useCallback(
    (key: 'Escape' | 'Tab' | 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') => {
      const mods = oneShotRef.current;
      const modsList = [
        ...(mods.ctrl ? ['ctrl'] : []),
        ...(mods.alt ? ['alt'] : []),
        ...(mods.shift ? ['shift'] : []),
        ...(mods.meta ? ['meta'] : []),
      ];
      const controlKey = keyToControlKey(key);
      if (controlKey) {
        controlsRef.current.sendKey(true, controlKey, 0, modsList);
        controlsRef.current.sendKey(false, controlKey, 0, modsList);
        setOneShot(clearOneShot());
      }
    },
    [],
  );

  // Fit mode: the canvas must fill the container in both directions (scale up and
  // down) while keeping the remote aspect exactly, and the element box must equal
  // the drawn image so clicks and the cursor overlay line up. CSS alone cannot do
  // both: `width: 100%` stretches when the height is clamped, and `max-width` never
  // upscales. So measure the container and compute the size.
  const [fitSize, setFitSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!fitToWindow) return;
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const w = stateRef.current.remoteWidth || 0;
      const h = stateRef.current.remoteHeight || 0;
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (w <= 0 || h <= 0 || cw <= 0 || ch <= 0) return;
      const scale = Math.min(cw / w, ch / h);
      const next = {
        w: Math.max(1, Math.floor(w * scale)),
        h: Math.max(1, Math.floor(h * scale)),
      };
      setFitSize((prev) => (prev && prev.w === next.w && prev.h === next.h ? prev : next));
    };

    // ResizeObserver delivers an initial notification on observe(), so there is
    // no separate first measurement (which would be a setState inside an effect).
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitToWindow, state.remoteWidth, state.remoteHeight]);

  const rw = state.remoteWidth || 1920;
  const rh = state.remoteHeight || 1080;

  const showCursor = pointerMode === 'trackpad' && state.remoteWidth > 0 && state.remoteHeight > 0;

  const cursorLeft = rw > 0 ? `${(cursor.x / rw) * 100}%` : '0';
  const cursorTop = rh > 0 ? `${(cursor.y / rh) * 100}%` : '0';

  return (
    <div ref={containerRef} className={fitToWindow ? styles.containerFit : styles.containerNative}>
      <div
        className={styles.canvasWrap}
        style={fitToWindow && fitSize ? { width: fitSize.w, height: fitSize.h } : undefined}
      >
        <canvas
          ref={canvasRef}
          className={fitToWindow ? styles.canvasFit : styles.canvasNative}
          width={rw}
          height={rh}
          style={fitToWindow ? { width: '100%', height: '100%' } : undefined}
        />
        {showCursor && (
          <svg
            className={styles.cursor}
            style={{ left: cursorLeft, top: cursorTop }}
            width="18"
            height="18"
            viewBox="0 0 18 18"
            aria-hidden="true"
            data-testid="trackpad-cursor"
          >
            <path
              d="M2 1 L2 14 L5.5 10.5 L8.5 16 L10.5 15 L7.5 9.5 L12.5 9 Z"
              fill="white"
              stroke="black"
              strokeWidth="1"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
      {keyboardOpen && (
        <div className={styles.modifierRowOverlay}>
          <ModifierRow
            oneShot={oneShot}
            onModifierChange={setOneShot}
            onSpecialKey={handleSpecialKey}
          />
        </div>
      )}
      <textarea
        ref={hiddenInputRef}
        className={styles.hiddenInput}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck="false"
        inputMode="text"
        tabIndex={-1}
        readOnly={!keyboardOpen}
        aria-label={t('keyboard.hiddenInput')}
      />
    </div>
  );
}

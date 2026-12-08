# Mobile input: control the remote machine from a phone or tablet

*From briefing B1, answered by the human on 2026-12-08.* Connecting from a phone works, but you can't click, drag, scroll or type. These choices decide how it should feel before a helper builds it.

## Goal

From a phone or tablet, drive the remote machine the way a desktop does: move a pointer, click,
drag, scroll, right-click, and type — including accented text and emoji through the phone's own
keyboard, and the keys a phone keyboard doesn't have (Ctrl, Alt, Esc, Tab, arrows).

Today the remote screen listens only to `mousedown`/`mousemove`/`wheel` and a physical keyboard
(`web/src/components/RemoteScreen.tsx`). A tap reaches the machine only because mobile browsers
emulate a mouse click; there is no touch handling and no way to type.

**Android Chrome is the bar for this work.** iOS Safari is a follow-up task, not a blocker.

## Decisions and why

### 1. Two pointer modes, **trackpad** by default
A trackpad keeps a cursor on the remote screen and moves it with relative drags; a tap clicks where
the cursor is. Direct touch jumps the cursor to the finger.

Trackpad is the default because a phone showing a 1920×1080 desktop has targets a few pixels wide —
relative dragging is the only way to hit them. Direct touch stays available because it is what some
people expect from a touch screen. The mode lives in the session toolbar, persists in `localStorage`
per browser (same pattern as Fit/1:1), and defaults to trackpad for everyone, desktop included —
desktop keeps its real mouse and is unaffected by the setting.

### 2. Gestures in the first version: **two-finger scroll** and **long-press right-click**
Two-finger drag scrolls the remote view; long-press (≈400 ms without moving) sends a right-click at
the cursor. These are the two gestures people miss most on a phone, and both map onto messages the
gateway already understands (wheel: mask 3; right button: 0x02).

**Pinch to zoom is out of scope for v1.** It needs its own design (zoom about the pinch centre,
re-fitting the canvas) and would delay the useful part.

### 3. Keyboard: **toolbar button plus a modifier row**
A phone shows its keyboard only for a focused text field, so the remote screen needs a hidden one.
A **keyboard button** in the session toolbar focuses it inside the user's tap (required for the soft
keyboard to open) and a **modifier row** above the remote screen supplies Ctrl, Alt, Shift, Esc, Tab
and the four arrow keys, which phone keyboards lack. Modifiers are one-shot: tapping Ctrl arms it for
the next key only, then it clears — the behaviour of phone keyboards everywhere, and it avoids a
stuck Ctrl nobody can see.

Typing goes through the existing key path (`sendKey` → `buildKeyPayload` in
`gateway/src/utils/keymap.ts`): printable text as `unicode` (field 5), control keys as `control_key`.
For IME input (accented letters, emoji, CJK) only the final composed string is sent, on
`compositionend`; intermediate `compositionupdate` text is dropped so the remote never sees half a
character.

### 4. Devices: **Android Chrome first**
Verified in the e2e suite with an emulated Android device against the **fake host**, so the checks are
reproducible without a phone. iOS Safari gets its own task: fullscreen and soft-keyboard behaviour
differ enough to need separate verification on a real device.

## How it fits the existing code

- **Touch and mouse share one path.** Use Pointer Events (`pointerdown`/`pointermove`/`pointerup`,
  `pointerType`), keep the existing mouse handlers for `pointerType === 'mouse'` so desktop behaviour
  and the current e2e suite are untouched.
- **`touch-action: none` on the canvas** (and `overscroll-behavior: contain` on the container), or the
  browser scrolls and pinch-zooms the page instead of sending input. Page scroll must not happen while
  a finger is on the remote screen.
- **Pointer moves are throttled** to one per animation frame and only sent when the rounded remote
  coordinate changed; a drag on a 60 Hz phone otherwise floods the relay.
- **Suppress the emulated mouse click** after a touch so one tap does not send both a touch event and
  a synthetic mouse event.
- **Trackpad cursor** is drawn as a small overlay element positioned over the canvas (not into the
  canvas bitmap, which the decoder owns).
- **Hidden input**: a visually hidden `<textarea>` next to the canvas, `autocapitalize="off"`,
  `autocorrect="off"`, `spellcheck="false"`, `inputmode="text"`. It is focused only from the toolbar
  button or a trackpad tap on touch devices; desktop never focuses it, so no focus stealing.

## Files it will touch

| Path | Why |
|---|---|
| `web/src/components/RemoteScreen.tsx` | pointer handling, modes, gestures, hidden input |
| `web/src/components/RemoteScreen.module.css` | cursor overlay, `touch-action`, hidden input |
| `web/src/App.tsx` + `App.module.css` | toolbar toggle + keyboard button, modifier row |
| `web/src/i18n/en.ts`, `pt-BR.ts` | new strings (both catalogues) |
| `web/src/utils/*` | mode persistence, coordinate maths with unit tests |
| `e2e/specs/` (+ `playwright.config.mjs`) | Android device project and touch assertions |
| `docs/TASKS.md`, `docs/DEVELOPMENT.md`, `docs/KNOWN_ISSUES.md` | R-13/R-13b status and how to run the mobile e2e |

No gateway change is expected. If one turns out to be unavoidable, it must be argued in the task
report, not slipped in.

## Out of scope

- Pinch to zoom of the remote screen (v2).
- iOS Safari verification on a real device (separate task).
- Cursor acceleration or sensitivity settings.
- Stylus pressure, multi-touch beyond two fingers, gyroscope.
- Clipboard, file transfer, multi-monitor — unrelated R-items.

## Done when

A reviewer can check each of these without knowing the code:

1. **Trackpad mode** on an emulated Android phone: dragging on the remote screen moves the pointer
   overlay; a tap sends a left click **at the cursor's position**; the mode survives a reload.
2. **Direct touch mode**: a tap at a point sends a left click at the remote coordinate under the
   finger, and a drag across the screen sends move events between the down and up.
3. **Gestures**: a two-finger drag sends wheel scroll messages; a long-press sends a right click.
   Neither scrolls or zooms the page.
4. **Typing**: the toolbar keyboard button focuses the hidden input, and typing `a` lands on the
   fake host as `unicode` 97; `Enter`, `Backspace`, `Tab` and an arrow key land as `control_key`
   values. An IME composition sends only the final string, once.
5. **Modifier row**: arming Ctrl and pressing `c` sends a key event carrying `ctrl`, and the arm
   clears afterwards.
6. **Exactly one event per tap**: with a touch tap, the fake host receives one down and one up, not a
   touch set plus an emulated mouse set.
7. **Desktop unchanged**: the existing mouse/keyboard e2e specs still pass and nothing steals focus
   from a desktop keyboard user.
8. **Checks pass**: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` in `web/`, and
   the e2e suite.
9. **Docs true**: `docs/TASKS.md` R-13/R-13b, `docs/DEVELOPMENT.md` (how to run the Android e2e
   project) and any README limitation describe what the code actually does.

## The human's answers

### How should a finger drive the mouse?

Both, trackpad by default (recommended)

### Which gestures should the first version support?

Two-finger scroll + long-press right-click (recommended)

### How should the phone's keyboard be opened, and what else does it need?

Toolbar button + modifier row (recommended)

### Which devices and browsers must be right on day one?

Android Chrome first, iOS later

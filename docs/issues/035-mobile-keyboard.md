# R-13b: mobile pointer and keyboard input

**Labels:** `help wanted`, `area:web` · **Milestone:** v0.3.0 — Everyday remote desktop

**Status:** shipped on `main` (T37/T38). Android Chrome is the verified target; iOS Safari is
still unverified.

**Context.** A phone can connect and a tap reaches the machine (mobile browsers emulate a mouse
click), but there is no touch handling at all: no drag, no scroll, no right-click, and no way to
type. A remote desktop you cannot type into is half usable.

**What shipped.**

- **Pointer modes** in the session toolbar: *Trackpad* (default) and *Direct touch*. Trackpad keeps
  a cursor overlay on the remote screen and moves it with relative drags; a tap clicks at the cursor
  position. Direct touch maps the finger position to the remote coordinate. The choice is stored in
  `localStorage` as `rclient_pointer_mode`.
- **Gestures:** a two-finger drag sends wheel/scroll messages; a long-press sends a right click.
  Pointer movement is throttled (one move per animation frame, and only when the rounded remote
  coordinate changes) and the page is prevented from scrolling/zooming while a finger is on the
  remote screen. Proven by e2e (8 tests in `e2e/specs/mobile-input.spec.mjs`, Playwright Pixel 5 project).
- **Keyboard:** a toolbar keyboard button focuses a hidden input so the on-screen keyboard can open.
  Typing is forwarded as `unicode` key events; Enter/Backspace/Tab/arrows/Esc are sent as control
  keys. IME composition sends only the final committed string (on `compositionend`), not the
  intermediate composition text.
- **Modifier row:** one-shot Ctrl/Alt/Shift plus Esc/Tab/arrow buttons. Arming a modifier applies it
  to the next key and then clears it. The row keeps the hidden input focused.
- **No desktop regression:** mouse/keyboard paths remain separate; touch input suppresses the
  emulated mouse-button sequence after a touch.

**Where.** `web/src/components/RemoteScreen.tsx`, `web/src/components/ModifierRow.tsx`,
`web/src/utils/pointerInput.ts`, `web/src/App.tsx`, and the i18n catalogues.

**Acceptance (what is true now).** Android Chrome: pointer, gestures (two-finger scroll, long-press right-click), and typing all work. Proven by e2e (8 tests in `e2e/specs/mobile-input.spec.mjs`, Playwright Pixel 5 project, run with `npm run test:e2e`): trackpad tap and drag, direct-mode tap at the finger, keyboard unicode input, Ctrl+letter as `chr` with the ctrl modifier, Tab as `control_key`. iOS Safari is unverified. Desktop mouse/keyboard behaviour is unchanged.

**Not in scope / still open.** iOS Safari verification, clipboard sync, and the
pre-existing Fit-mode canvas stretch on short/wide windows (T41).

// Mobile input testing: touch, gestures, and mobile keyboard on emulated Android.
//
// Tests verify that the mobile UI can control the remote machine through touch,
// gestures, and the on-screen keyboard, matching desktop keyboard+mouse behavior.
// Runs only on the Mobile Chrome (Android) project via testIgnore in playwright.config.mjs.

import {
  test,
  expect,
  connect,
  canvasGeometry,
  clickCanvasPoint,
} from './fixtures.mjs';

// Mobile-only tests with CDP touch event helpers
test.describe('mobile input on emulated Android', () => {
  // Helper to get touch point on canvas
  async function getTouchPoint(page, percentX = 0.5, percentY = 0.5) {
    const box = await canvasGeometry(page);
    if (!box) throw new Error('no canvas for touch point');
    return {
      x: box.x + (percentX * box.width),
      y: box.y + (percentY * box.height),
      canvasX: Math.round(percentX * box.pw),
      canvasY: Math.round(percentY * box.ph),
    };
  }

  // Helper: send a touch tap via CDP Input.dispatchTouchEvent
  async function tapTouch(page, x, y) {
    const client = await page.context().newCDPSession(page);
    try {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
      });
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
    } finally {
      await client.detach();
    }
  }

  // Helper: send a touch drag via CDP Input.dispatchTouchEvent
  async function dragTouch(page, fromX, fromY, toX, toY) {
    const client = await page.context().newCDPSession(page);
    try {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: Math.round(fromX), y: Math.round(fromY) }],
      });
      // Send a few move events along the path
      for (let i = 1; i <= 5; i++) {
        const t = i / 5;
        const x = fromX + (toX - fromX) * t;
        const y = fromY + (toY - fromY) * t;
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
        });
      }
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
    } finally {
      await client.detach();
    }
  }

  // Helper: send a two-finger scroll via CDP Input.dispatchTouchEvent
  async function twoFingerScroll(page, fromX, fromY, toX, toY) {
    const client = await page.context().newCDPSession(page);
    try {
      // Start with two fingers
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          { x: Math.round(fromX - 30), y: Math.round(fromY) },
          { x: Math.round(fromX + 30), y: Math.round(fromY) },
        ],
      });
      // Move both fingers together (simulates scroll)
      for (let i = 1; i <= 5; i++) {
        const t = i / 5;
        const y = fromY + (toY - fromY) * t;
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [
            { x: Math.round(fromX - 30), y: Math.round(y) },
            { x: Math.round(fromX + 30), y: Math.round(y) },
          ],
        });
      }
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
    } finally {
      await client.detach();
    }
  }

  // Helper: send a long-press via CDP (hold for ~400ms)
  async function longPress(page, x, y) {
    const client = await page.context().newCDPSession(page);
    try {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
      });
      // Hold for 400ms
      await new Promise(resolve => setTimeout(resolve, 400));
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
    } finally {
      await client.detach();
    }
  }

  test('trackpad mode: tap sends one left click at cursor', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    await stack.control.clearEvents();

    const point = await getTouchPoint(page, 0.5, 0.5);
    await tapTouch(page, point.x, point.y);

    // Left button down = (0x01 << 3) | 1 = 9
    // Left button up = (0x01 << 3) | 2 = 10
    const MOUSE_LEFT_DOWN = 9;
    const MOUSE_LEFT_UP = 10;

    await expect.poll(async () => {
      const events = await stack.control.events('mouse');
      const downEvents = events.filter((e) => e.detail.mask === MOUSE_LEFT_DOWN);
      const upEvents = events.filter((e) => e.detail.mask === MOUSE_LEFT_UP);
      return downEvents.length === 1 && upEvents.length === 1;
    }, { message: 'one touch tap should send exactly one down and one up' }).toBe(true);
  });

  test('trackpad mode: drag moves the cursor', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    await stack.control.clearEvents();

    const fromPoint = await getTouchPoint(page, 0.3, 0.3);
    const toPoint = await getTouchPoint(page, 0.7, 0.7);

    await dragTouch(page, fromPoint.x, fromPoint.y, toPoint.x, toPoint.y);

    // Drag should send mouse move events with increasing x coordinate
    // (dragging from 30% to 70% of width, so x should increase noticeably)
    await expect.poll(async () => {
      const events = await stack.control.events('mouse');
      const moveEvents = events.filter((e) => e.detail.mask === 0);
      if (moveEvents.length < 2) return false;

      // Compare first and last move events
      const firstX = moveEvents[0].detail.x;
      const lastX = moveEvents[moveEvents.length - 1].detail.x;

      // Cursor should have moved significantly (dragging from 0.3 to 0.7 width)
      return lastX > firstX + 50; // Clear directional movement
    }, { message: 'drag should move cursor from start to end (x should increase)' }).toBe(true);
  });

  test('direct touch mode: tap at point sends click at finger location', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    // Switch from trackpad (default) to direct mode
    const modeToggle = page.locator('[data-testid="pointer-mode-toggle"]');
    await expect(modeToggle).toBeVisible({ timeout: 10_000 });
    await modeToggle.click();

    // Verify we're in direct mode (toggle should show we're in direct)
    // (aria-pressed toggling or visual confirmation)
    await page.waitForTimeout(100); // Brief wait for state update

    await stack.control.clearEvents();

    // Tap at a distinctive point (corner area, not center where cursor starts)
    const point = await getTouchPoint(page, 0.1, 0.1);
    await tapTouch(page, point.x, point.y);

    const MOUSE_LEFT_DOWN = 9;

    // In direct mode, the click should be at the tapped finger location, not cursor
    await expect.poll(async () => {
      const events = await stack.control.events('mouse');
      const down = events.find((e) => e.detail.mask === MOUSE_LEFT_DOWN);
      if (!down) return false;

      // Allow ~2px tolerance as in desktop tests
      return Math.abs(down.detail.x - point.canvasX) <= 2 &&
             Math.abs(down.detail.y - point.canvasY) <= 2;
    }, { message: 'direct mode tap should click at finger location, not cursor' }).toBe(true);
  });

  test('gesture: two-finger scroll sends wheel events', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    await stack.control.clearEvents();

    const fromPoint = await getTouchPoint(page, 0.5, 0.3);
    const toPoint = await getTouchPoint(page, 0.5, 0.7);

    // Scroll with two fingers
    await twoFingerScroll(page, fromPoint.x, fromPoint.y, toPoint.x, toPoint.y);

    // Should receive wheel events
    await expect.poll(async () => {
      const events = await stack.control.events('mouse');
      // Wheel events have mask & 3 == 3 (wheel type)
      return events.some((e) => (e.detail.mask & 3) === 3);
    }, { message: 'two-finger scroll should send wheel events' }).toBe(true);
  });

  test('gesture: long-press sends right click', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    await stack.control.clearEvents();

    const point = await getTouchPoint(page, 0.5, 0.5);
    await longPress(page, point.x, point.y);

    // Right button = 0x02, down = 1, up = 2
    // Right down = (0x02 << 3) | 1 = 17
    // Right up = (0x02 << 3) | 2 = 18
    const MOUSE_RIGHT_DOWN = 17;
    const MOUSE_RIGHT_UP = 18;

    await expect.poll(async () => {
      const events = await stack.control.events('mouse');
      const hasDown = events.some((e) => e.detail.mask === MOUSE_RIGHT_DOWN);
      const hasUp = events.some((e) => e.detail.mask === MOUSE_RIGHT_UP);
      return hasDown && hasUp;
    }, { message: 'long-press should send right-click (down and up)' }).toBe(true);
  });

  test('keyboard button focuses hidden input and types reach host as unicode', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    const keyboardButton = page.locator('button:has-text("Keyboard")');
    if ((await keyboardButton.count()) === 0) {
      test.skip('keyboard button not found (mobile UI may not be enabled yet)');
    }

    await expect(keyboardButton).toBeVisible({ timeout: 10_000 });
    await keyboardButton.click();

    await stack.control.clearEvents();
    await page.keyboard.type('a');

    await expect.poll(async () => {
      const keyEvents = await stack.control.events('key');
      return keyEvents.some((e) => e.detail.unicode === 97);
    }, { message: "typing 'a' should send unicode 97 to host" }).toBe(true);
  });

  test('modifier row: Ctrl + typing sends character with ctrl modifier', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    const keyboardButton = page.locator('button:has-text("Keyboard")');
    if ((await keyboardButton.count()) === 0) {
      test.skip('keyboard button not found');
    }
    await expect(keyboardButton).toBeVisible({ timeout: 10_000 });
    await keyboardButton.click();

    const ctrlButton = page.locator('button:has-text("Ctrl")');
    if ((await ctrlButton.count()) === 0) {
      test.skip('Ctrl button not found in modifier row');
    }

    await ctrlButton.click();

    await stack.control.clearEvents();
    await page.keyboard.type('c');

    await expect.poll(async () => {
      const keyEvents = await stack.control.events('key');
      const ctrlC = keyEvents.find(
        (e) => e.detail.down === true && e.detail.chr === 'c'.codePointAt(0),
      );
      return ctrlC && ctrlC.detail.modifiers && ctrlC.detail.modifiers.includes(4);
    }, { message: 'Ctrl+c should send chr: 99 with modifier 4 (ctrl)' }).toBe(true);
  });

  test('modifier row: Tab sends control_key 31', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    const keyboardButton = page.locator('button:has-text("Keyboard")');
    if ((await keyboardButton.count()) === 0) {
      test.skip('keyboard button not found');
    }
    await expect(keyboardButton).toBeVisible({ timeout: 10_000 });
    await keyboardButton.click();

    const tabButton = page.locator('button:has-text("Tab")');
    if ((await tabButton.count()) === 0) {
      test.skip('Tab button not found in modifier row');
    }

    await stack.control.clearEvents();
    await tabButton.click();

    await expect.poll(async () => {
      const keyEvents = await stack.control.events('key');
      const hasDown = keyEvents.some((e) => e.detail.down === true && e.detail.control_key === 31);
      const hasUp = keyEvents.some((e) => e.detail.down === false && e.detail.control_key === 31);
      return hasDown && hasUp;
    }, { message: 'Tab should send control_key: 31 for down and up' }).toBe(true);
  });

  // T45: the mobile session layout. The layout bug (the modifier row squeezing
  // the canvas, the toolbar overflowing and zooming the page out) reproduces on
  // the fake host, so no real machine is needed.
  test('layout: fits a phone screen without overflow and the keyboard does not squeeze the canvas', async ({ page, stack }) => {
    // Pixel 7: 412x915, coarse pointer.
    await page.setViewportSize({ width: 412, height: 915 });

    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    // 1. No horizontal overflow: the layout width equals the visual viewport.
    //    Chrome only zooms the page out (the 'desktop site on a phone' look)
    //    when the content is wider than the viewport, so this is the real check.
    const widths = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(widths.clientWidth).toBe(412);
    expect(widths.innerWidth).toBe(412);
    expect(widths.clientWidth).toBe(widths.innerWidth);
    expect(widths.scrollWidth).toBeLessThanOrEqual(412);

    // 2. The right edge of the last toolbar control is inside the viewport.
    const toolbarRight = await page.evaluate(() => {
      const toolbar = document.querySelector('[role="toolbar"]');
      if (!toolbar) return null;
      const controls = Array.from(toolbar.querySelectorAll('button, select'));
      const visible = controls.filter((el) => el.getBoundingClientRect().width > 0);
      if (visible.length === 0) return null;
      return Math.max(...visible.map((el) => el.getBoundingClientRect().right));
    });
    expect(toolbarRight, 'toolbar should exist').not.toBeNull();
    expect(toolbarRight).toBeLessThanOrEqual(412);

    // 3. The canvas keeps the remote aspect and uses most of the width in
    //    portrait (a 640x360 landscape frame is width-limited here).
    const remoteAspect = 640 / 360;
    const before = await canvasGeometry(page);
    expect(before.width).toBeGreaterThan(412 * 0.9);
    expect(Math.abs(before.width / before.height - remoteAspect)).toBeLessThan(0.02);

    // The frame is centred in the screen area: the gap above equals the gap
    // below, so it is not pinned to an edge with a dead band on one side.
    const gaps = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const toolbar = document.querySelector('[role="toolbar"]');
      if (!canvas) return null;
      const r = canvas.getBoundingClientRect();
      const toolbarBottom = toolbar ? toolbar.getBoundingClientRect().bottom : 0;
      return { above: r.top - toolbarBottom, below: window.innerHeight - r.bottom };
    });
    expect(gaps).not.toBeNull();
    expect(Math.abs(gaps.above - gaps.below)).toBeLessThanOrEqual(4);

    // 4. Opening the in-page keyboard row must not change the canvas box at all:
    //    the row overlays the screen instead of becoming a flex sibling.
    const keyboardButton = page.locator('button:has-text("Keyboard")');
    await expect(keyboardButton).toBeVisible({ timeout: 10_000 });
    await keyboardButton.click();

    const modifierRow = page.getByRole('toolbar', { name: 'Keyboard modifiers' });
    await expect(modifierRow).toBeVisible({ timeout: 10_000 });

    const during = await canvasGeometry(page);
    expect(Math.abs(during.width - before.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(during.height - before.height)).toBeLessThanOrEqual(1);

    // The row overlays the screen area: it is anchored to the bottom of the
    // viewport (the screen area runs from below the toolbar to the bottom), not
    // beside the canvas. If it sat beside the canvas the canvas width above
    // would have shrunk.
    const rowBox = await modifierRow.boundingBox();
    expect(rowBox).not.toBeNull();
    expect(rowBox.width).toBeLessThanOrEqual(412);
    const viewportHeight = await page.evaluate(() => window.innerHeight);
    expect(rowBox.y + rowBox.height).toBeGreaterThan(viewportHeight - 8);
    // It must overlap the screen area rather than float over the toolbar.
    expect(rowBox.y).toBeGreaterThan(40);

    // 5. Every interactive control on a coarse pointer is at least 44x44.
    const tooSmall = await page.evaluate(() => {
      const toolbar = document.querySelector('[role="toolbar"]');
      const controls = [
        ...(toolbar ? Array.from(toolbar.querySelectorAll('button, select')) : []),
        ...Array.from(document.querySelectorAll('[class*="modifierBtn"]')),
      ];
      return controls
        .filter((el) => el.getBoundingClientRect().width > 0)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { label: el.textContent?.trim().slice(0, 20), w: r.width, h: r.height };
        })
        .filter((c) => c.w < 44 || c.h < 44);
    });
    expect(tooSmall, `touch targets below 44x44: ${JSON.stringify(tooSmall)}`).toEqual([]);

    // 6. The overflow menu (language and theme, moved off the bar on a phone)
    //    is reachable and its controls are also touch-sized.
    const overflowBtn = page.getByTestId('toolbar-overflow');
    await expect(overflowBtn).toBeVisible({ timeout: 5_000 });
    await overflowBtn.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible({ timeout: 5_000 });
    const menuControls = await page.evaluate(() => {
      const m = document.querySelector('[role="menu"]');
      if (!m) return [];
      return Array.from(m.querySelectorAll('select, button')).map((el) => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
      });
    });
    expect(menuControls.length).toBeGreaterThan(0);
    for (const c of menuControls) {
      expect(c.w).toBeGreaterThanOrEqual(44);
      expect(c.h).toBeGreaterThanOrEqual(44);
    }
  });
});

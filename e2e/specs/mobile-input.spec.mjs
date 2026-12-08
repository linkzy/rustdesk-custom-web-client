// Mobile input testing: touch, gestures, and mobile keyboard on emulated Android.
//
// Tests verify that the mobile UI can control the remote machine through touch,
// gestures, and the on-screen keyboard, matching desktop keyboard+mouse behavior.

import {
  test,
  expect,
  connect,
  canvasGeometry,
  canvasColours,
  canvasFingerprint,
  clickCanvasPoint,
} from './fixtures.mjs';

// Use test.describe to group mobile-specific tests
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

  // Helper to send a pointer tap (touch down + up)
  async function tapPoint(page, x, y) {
    await page.touchscreen.tap(x, y);
  }

  // Helper to send a pointer drag (simple version using mouse events)
  async function dragPointer(page, fromX, fromY, toX, toY) {
    await page.mouse.move(fromX, fromY);
    await page.mouse.down();
    await page.mouse.move(toX, toY);
    await page.mouse.up();
  }

  test('skips gracefully if touch is not supported', async ({ context }) => {
    // This test documents the skip behavior: on desktop, touch APIs are unavailable
    // Skip message will explain why this test suite is skipped
    if (!context.touchscreen) {
      test.skip('touch is not supported in this context');
    }
  });

  test('keyboard button focuses hidden input and types reach host as unicode', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    // Find and click the keyboard button in the toolbar
    const keyboardButton = page.locator('button:has-text("Keyboard")');
    if ((await keyboardButton.count()) === 0) {
      test.skip('keyboard button not found (not a mobile context)');
    }

    // Wait for button to be visible and click it
    await expect(keyboardButton).toBeVisible({ timeout: 10_000 });
    await keyboardButton.click();

    // Now type through the hidden input (page.keyboard types into the focused element)
    await stack.control.clearEvents();
    await page.keyboard.type('a');

    // 'a' should reach the host as unicode 97
    await expect.poll(async () => {
      const keyEvents = await stack.control.events('key');
      return keyEvents.some((e) => e.detail.unicode === 97);
    }, { message: "typing 'a' should send unicode 97 to host" }).toBe(true);
  });

  test('modifier row: Ctrl + typing sends character with ctrl modifier', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    // Open keyboard
    const keyboardButton = page.locator('button:has-text("Keyboard")');
    if ((await keyboardButton.count()) === 0) {
      test.skip('keyboard button not found (not a mobile context)');
    }
    await expect(keyboardButton).toBeVisible({ timeout: 10_000 });
    await keyboardButton.click();

    // Find Ctrl button in modifier row
    const ctrlButton = page.locator('button:has-text("Ctrl")');
    if ((await ctrlButton.count()) === 0) {
      test.skip('Ctrl button not found in modifier row');
    }

    // Click Ctrl to arm it
    await ctrlButton.click();

    // Now type 'c'
    await stack.control.clearEvents();
    await page.keyboard.type('c');

    // Should receive {chr: 99, modifiers: [4]} where 4 = ctrl
    await expect.poll(async () => {
      const keyEvents = await stack.control.events('key');
      const ctrlC = keyEvents.find(
        (e) => e.detail.down === true && e.detail.chr === 'c'.codePointAt(0),
      );
      return ctrlC && ctrlC.detail.modifiers && ctrlC.detail.modifiers.includes(4);
    }, { message: 'Ctrl+c should send chr: 99 with modifier 4 (ctrl)' }).toBe(true);
  });

  test('Tab from modifier row sends control_key: 31', async ({ page, stack }) => {
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    // Open keyboard
    const keyboardButton = page.locator('button:has-text("Keyboard")');
    if ((await keyboardButton.count()) === 0) {
      test.skip('keyboard button not found (not a mobile context)');
    }
    await expect(keyboardButton).toBeVisible({ timeout: 10_000 });
    await keyboardButton.click();

    // Find Tab button
    const tabButton = page.locator('button:has-text("Tab")');
    if ((await tabButton.count()) === 0) {
      test.skip('Tab button not found in modifier row');
    }

    // Click Tab
    await stack.control.clearEvents();
    await tabButton.click();

    // Should send control_key: 31 for both down and up
    await expect.poll(async () => {
      const keyEvents = await stack.control.events('key');
      const hasDown = keyEvents.some((e) => e.detail.down === true && e.detail.control_key === 31);
      const hasUp = keyEvents.some((e) => e.detail.down === false && e.detail.control_key === 31);
      return hasDown && hasUp;
    }, { message: 'Tab should send control_key: 31 for down and up' }).toBe(true);
  });

  test('trackpad mode: tap sends one left click at cursor', async ({ page, context, stack }) => {
    // Skip on desktop (no touch support)
    if (!context.hasTouch) {
      test.skip('touch is not supported on this browser context');
    }

    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    // Clear any initial events
    await stack.control.clearEvents();

    // Get a point on the canvas for tapping
    const point = await getTouchPoint(page, 0.5, 0.5);

    // Tap the canvas (one touch down + up)
    await tapPoint(page, point.x, point.y);

    // Should receive exactly one left-click (down + up)
    // Left button down = (0x01 << 3) | 1 = 9
    const MOUSE_LEFT_DOWN = 9;
    const MOUSE_LEFT_UP = 8;

    await expect.poll(async () => {
      const events = await stack.control.events('mouse');
      const downEvents = events.filter((e) => e.detail.mask === MOUSE_LEFT_DOWN);
      const upEvents = events.filter((e) => e.detail.mask === MOUSE_LEFT_UP);
      return downEvents.length === 1 && upEvents.length === 1;
    }, { message: 'one touch tap should send exactly one down and one up' }).toBe(true);
  });

  test('desktop specs still pass: mouse click reaches host', async ({ page, stack }) => {
    // This test verifies that desktop mouse input still works (no regression)
    await connect(page, { id: stack.fakeHost.id, password: stack.fakeHost.password });
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await stack.control.waitForFrames(10);

    await stack.control.clearEvents();

    const box = await canvasGeometry(page);
    const clickX = Math.round(box.pw * 0.25);
    const clickY = Math.round(box.ph * 0.75);
    await clickCanvasPoint(page, clickX, clickY);

    const MOUSE_LEFT_DOWN = 9;
    await expect.poll(async () => {
      const events = await stack.control.events('mouse');
      return events.some((e) => e.detail.mask === MOUSE_LEFT_DOWN);
    }, { message: 'mouse click should reach the host' }).toBe(true);

    const down = (await stack.control.events('mouse')).find((e) => e.detail.mask === MOUSE_LEFT_DOWN);
    expect(Math.abs(down.detail.x - clickX)).toBeLessThanOrEqual(2);
    expect(Math.abs(down.detail.y - clickY)).toBeLessThanOrEqual(2);
  });
});

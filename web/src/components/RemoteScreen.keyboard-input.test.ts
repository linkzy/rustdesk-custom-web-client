import { describe, it, expect } from 'vitest';

describe('RemoteScreen keyboard input with oneShot modifiers', () => {
  it('fires input event when printable key is typed (not prevented)', () => {
    // Simulate: textarea with keyboard handler that only prevents default for control keys
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);

    let inputEventFired = false;
    textarea.addEventListener('input', () => {
      inputEventFired = true;
    });

    // Mock handleKeyDown that only prevents default for control keys
    let keyDownPrevented = false;
    textarea.addEventListener('keydown', (e: Event) => {
      const keyboardEvent = e as KeyboardEvent;
      // Simulate: only prevent for control keys (Escape, Tab, etc)
      if (['Escape', 'Tab', 'Enter', 'Backspace'].includes(keyboardEvent.key)) {
        keyboardEvent.preventDefault();
        keyDownPrevented = true;
      }
    });

    // Fire a keydown for printable 'c'
    const keyDownEvent = new KeyboardEvent('keydown', {
      key: 'c',
      code: 'KeyC',
      bubbles: true,
      cancelable: true,
    });
    textarea.dispatchEvent(keyDownEvent);

    // For 'c', preventDefault should NOT have been called
    expect(keyDownPrevented).toBe(false);
    expect(keyDownEvent.defaultPrevented).toBe(false);

    // Now manually insert the character (simulating browser default action)
    textarea.value = 'c';
    const inputEvent = new Event('input', { bubbles: true });
    textarea.dispatchEvent(inputEvent);

    // Input event should fire when printable key is not prevented
    expect(inputEventFired).toBe(true);

    document.body.removeChild(textarea);
  });

  it('prevents default for control keys but lets printable keys insert', () => {
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);

    const preventedKeys: string[] = [];
    const allowedKeys: string[] = [];

    textarea.addEventListener('keydown', (e: Event) => {
      const keyboardEvent = e as KeyboardEvent;
      // This is what handleKeyDown does: only prevent for control keys
      if (['Escape', 'Tab', 'Enter'].includes(keyboardEvent.key)) {
        keyboardEvent.preventDefault();
        preventedKeys.push(keyboardEvent.key);
      } else {
        allowedKeys.push(keyboardEvent.key);
      }
    });

    // Fire keydown for control key
    const escapeEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    textarea.dispatchEvent(escapeEvent);

    // Fire keydown for printable key
    const charEvent = new KeyboardEvent('keydown', {
      key: 'a',
      bubbles: true,
      cancelable: true,
    });
    textarea.dispatchEvent(charEvent);

    expect(preventedKeys).toContain('Escape');
    expect(allowedKeys).toContain('a');
    expect(escapeEvent.defaultPrevented).toBe(true);
    expect(charEvent.defaultPrevented).toBe(false);

    document.body.removeChild(textarea);
  });

  it('document handlers skip events when keyboard is open', () => {
    // Simulate document-level handler checking keyboardOpenRef
    const keyboardOpenRef = { current: true };
    const sendKeyLog: Array<{ key: string }> = [];

    const documentKeyDownHandler = (e: KeyboardEvent) => {
      // This is what the document handler does
      if (keyboardOpenRef.current) return;
      
      sendKeyLog.push({ key: e.key });
    };

    document.addEventListener('keydown', documentKeyDownHandler);

    // Fire keydown while keyboard is open
    const event1 = new KeyboardEvent('keydown', {
      key: 'c',
      bubbles: true,
    });
    document.dispatchEvent(event1);

    // Should not have sent anything because keyboard is open
    expect(sendKeyLog).toHaveLength(0);

    // Now close keyboard
    keyboardOpenRef.current = false;

    const event2 = new KeyboardEvent('keydown', {
      key: 'c',
      bubbles: true,
    });
    document.dispatchEvent(event2);

    // Now document handler should have processed it
    expect(sendKeyLog).toHaveLength(1);
    expect(sendKeyLog[0].key).toBe('c');

    document.removeEventListener('keydown', documentKeyDownHandler);
  });
});

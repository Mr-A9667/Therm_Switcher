import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeDetectedKeyEvent,
  formatKeyboardEventToHotkey,
  formatWin32VkHex,
  matchesKeyboardEvent,
  parseHotkey,
} from './hotkeyParser';

test('parseHotkey parses standard overlay, F9, F17, and Dell-GKey combinations with exact Win32 VK codes', () => {
  const altG = parseHotkey('Alt+G', { requireModifier: true });
  assert.ok(altG);
  assert.equal(altG.display, 'Alt+G');
  assert.equal(altG.win32Modifiers, 0x0001);
  assert.equal(altG.win32Vk, 0x47);
  assert.equal(altG.isAcpiOnly, false);

  const ctrlShiftG = parseHotkey('Ctrl+Shift+G', { requireModifier: true });
  assert.ok(ctrlShiftG);
  assert.equal(ctrlShiftG.display, 'Ctrl+Shift+G');
  assert.equal(ctrlShiftG.win32Modifiers, 0x0002 | 0x0004);
  assert.equal(ctrlShiftG.win32Vk, 0x47);

  const f9 = parseHotkey('F9');
  assert.ok(f9);
  assert.equal(f9.display, 'F9');
  assert.equal(f9.win32Modifiers, 0);
  assert.equal(f9.win32Vk, 0x78);
  assert.equal(f9.isAcpiOnly, false);

  const f17 = parseHotkey('F17');
  assert.ok(f17);
  assert.equal(f17.display, 'F17');
  assert.equal(f17.win32Vk, 0x80);
  assert.equal(formatWin32VkHex(f17.win32Vk), '0x80');

  const customAltO = parseHotkey('alt+o', { requireModifier: true });
  assert.ok(customAltO);
  assert.equal(customAltO.display, 'Alt+O');
  assert.equal(customAltO.win32Modifiers, 0x0001);
  assert.equal(customAltO.win32Vk, 0x4f);

  const acpi = parseHotkey('Dell-GKey');
  assert.ok(acpi);
  assert.equal(acpi.isAcpiOnly, true);
  assert.equal(acpi.display, 'Dell-GKey');
  assert.equal(acpi.win32Vk, 0x80);
});

test('parseHotkey rejects unsafe single typing keys or bare Shift+letter combos', () => {
  assert.equal(parseHotkey('G', { requireModifier: true }), null);
  assert.equal(parseHotkey('Shift+G', { requireModifier: true }), null);
  assert.equal(parseHotkey('', { requireModifier: true }), null);
  assert.equal(parseHotkey('Ctrl+Alt+UnknownKey', { requireModifier: true }), null);
});

test('formatKeyboardEventToHotkey, describeDetectedKeyEvent, and matchesKeyboardEvent handle modifiers and Dell G-Key F17', () => {
  const recorded = formatKeyboardEventToHotkey(
    { key: 'o', code: 'KeyO', ctrlKey: false, altKey: true, shiftKey: false },
    { requireModifier: true }
  );
  assert.equal(recorded, 'Alt+O');

  const detectedF17 = describeDetectedKeyEvent({
    key: 'F17',
    code: 'F17',
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
  });
  assert.equal(detectedF17.label, 'F17');
  assert.equal(detectedF17.vkHex, '0x80');
  assert.equal(detectedF17.isDellGKeyCandidate, true);

  const detectedAltM = describeDetectedKeyEvent({
    key: 'm',
    code: 'KeyM',
    ctrlKey: false,
    altKey: true,
    shiftKey: false,
  });
  assert.equal(detectedAltM.label, 'Alt+M');
  assert.equal(detectedAltM.vkHex, '0x4D');
  assert.equal(detectedAltM.isDellGKeyCandidate, false);

  assert.equal(
    matchesKeyboardEvent('Alt+O', {
      key: 'ø', // macOS/intl Alt+O dead char fallback via event.code
      code: 'KeyO',
      ctrlKey: false,
      altKey: true,
      shiftKey: false,
    }),
    true
  );

  assert.equal(
    matchesKeyboardEvent('F9', {
      key: 'F9',
      code: 'F9',
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    }),
    true
  );

  assert.equal(
    matchesKeyboardEvent('Dell-GKey', {
      key: 'F17',
      code: 'F17',
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    }),
    true
  );

  assert.equal(
    matchesKeyboardEvent('F9', {
      key: 'F9',
      code: 'F9',
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
    }),
    false
  );
});

export interface ParsedHotkey {
  raw: string;
  display: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string; // Uppercase A-Z, 0-9, or F1-F12
  win32Modifiers: number; // MOD_ALT=1, MOD_CONTROL=2, MOD_SHIFT=4
  win32Vk: number;
  isAcpiOnly: boolean;
}

const MOD_ALT = 0x0001;
const MOD_CONTROL = 0x0002;
const MOD_SHIFT = 0x0004;

const KEY_TO_VK: Record<string, number> = {
  A: 0x41, B: 0x42, C: 0x43, D: 0x44, E: 0x45, F: 0x46, G: 0x47,
  H: 0x48, I: 0x49, J: 0x4a, K: 0x4b, L: 0x4c, M: 0x4d, N: 0x4e,
  O: 0x4f, P: 0x50, Q: 0x51, R: 0x52, S: 0x53, T: 0x54, U: 0x55,
  V: 0x56, W: 0x57, X: 0x58, Y: 0x59, Z: 0x5a,
  '0': 0x30, '1': 0x31, '2': 0x32, '3': 0x33, '4': 0x34,
  '5': 0x35, '6': 0x36, '7': 0x37, '8': 0x38, '9': 0x39,
  F1: 0x70, F2: 0x71, F3: 0x72, F4: 0x73, F5: 0x74, F6: 0x75,
  F7: 0x76, F8: 0x77, F9: 0x78, F10: 0x79, F11: 0x7a, F12: 0x7b,
  F13: 0x7c, F14: 0x7d, F15: 0x7e, F16: 0x7f, F17: 0x80, F18: 0x81,
  F19: 0x82, F20: 0x83, F21: 0x84, F22: 0x85, F23: 0x86, F24: 0x87,
};

export function formatWin32VkHex(vk: number): string {
  return `0x${vk.toString(16).toUpperCase().padStart(2, '0')}`;
}

export function normalizeHotkeyKey(rawKey: string): string | null {
  if (!rawKey) return null;
  const trimmed = rawKey.trim().toUpperCase();
  if (KEY_TO_VK[trimmed] !== undefined) return trimmed;
  return null;
}

export function parseHotkey(
  input: string,
  options: { requireModifier?: boolean } = {}
): ParsedHotkey | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (trimmed === 'Dell-GKey' || trimmed === 'Dell G-Key') {
    return {
      raw: 'Dell-GKey',
      display: 'Dell-GKey',
      ctrl: false,
      alt: false,
      shift: false,
      key: 'F17',
      win32Modifiers: 0,
      win32Vk: 0x80,
      isAcpiOnly: true,
    };
  }

  const parts = trimmed.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  let ctrl = false;
  let alt = false;
  let shift = false;
  let mainKey: string | null = null;

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control') {
      ctrl = true;
    } else if (lower === 'alt') {
      alt = true;
    } else if (lower === 'shift') {
      shift = true;
    } else {
      const normalized = normalizeHotkeyKey(part);
      if (!normalized || mainKey !== null) return null;
      mainKey = normalized;
    }
  }

  if (!mainKey) return null;
  const isFunctionKey = mainKey.startsWith('F') && mainKey.length >= 2;
  const hasModifier = ctrl || alt || shift;

  if (options.requireModifier && !hasModifier && !isFunctionKey) {
    return null;
  }

  // Prevent bare Shift+letter/number as a global hotkey (interferes with typing)
  if (!ctrl && !alt && shift && !isFunctionKey) {
    return null;
  }

  const tokens: string[] = [];
  if (ctrl) tokens.push('Ctrl');
  if (alt) tokens.push('Alt');
  if (shift) tokens.push('Shift');
  tokens.push(mainKey);

  let win32Modifiers = 0;
  if (alt) win32Modifiers |= MOD_ALT;
  if (ctrl) win32Modifiers |= MOD_CONTROL;
  if (shift) win32Modifiers |= MOD_SHIFT;

  const display = tokens.join('+');
  return {
    raw: display,
    display,
    ctrl,
    alt,
    shift,
    key: mainKey,
    win32Modifiers,
    win32Vk: KEY_TO_VK[mainKey],
    isAcpiOnly: false,
  };
}

export function formatKeyboardEventToHotkey(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  options: { requireModifier?: boolean } = {}
): string | null {
  let candidate = event.key;

  // On Alt+key on some layouts, event.key can produce special chars; fall back to event.code
  if (event.code) {
    if (event.code.startsWith('Key') && event.code.length === 4) {
      candidate = event.code.slice(3);
    } else if (event.code.startsWith('Digit') && event.code.length === 6) {
      candidate = event.code.slice(5);
    } else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) {
      candidate = event.code;
    }
  }

  const key = normalizeHotkeyKey(candidate);
  if (!key) return null;

  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(key);

  const parsed = parseHotkey(parts.join('+'), options);
  return parsed ? parsed.display : null;
}

export interface HardwareKeyDetection {
  label: string;
  vkHex: string;
  code: string;
  isDellGKeyCandidate: boolean;
}

export function describeDetectedKeyEvent(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey'>
): HardwareKeyDetection {
  const keyOnly = formatEventKeyOnly(event);
  const vk = keyOnly ? KEY_TO_VK[keyOnly] : undefined;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(keyOnly ?? (event.key || event.code || 'Unknown'));

  const label = parts.join('+');
  const vkHex = vk !== undefined ? formatWin32VkHex(vk) : 'ACPI/OEM';
  const isDellGKeyCandidate = keyOnly === 'F9' || keyOnly === 'F17';
  return {
    label,
    vkHex,
    code: event.code || event.key || 'Unknown',
    isDellGKeyCandidate,
  };
}

export function matchesKeyboardEvent(
  hotkey: string,
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey'>
): boolean {
  const parsed = parseHotkey(hotkey);
  if (!parsed) return false;

  // Treat Dell-GKey as matching direct F9 or F17 in the interactive web simulator
  if (parsed.isAcpiOnly) {
    return (
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey &&
      (event.key === 'F9' || event.code === 'F9' || event.key === 'F17' || event.code === 'F17')
    );
  }

  if (
    event.ctrlKey !== parsed.ctrl ||
    event.altKey !== parsed.alt ||
    event.shiftKey !== parsed.shift
  ) {
    return false;
  }

  const eventKey = formatEventKeyOnly(event);
  return eventKey === parsed.key;
}

function formatEventKeyOnly(
  event: Pick<KeyboardEvent, 'key' | 'code'>
): string | null {
  if (event.code) {
    if (event.code.startsWith('Key') && event.code.length === 4) {
      return event.code.slice(3).toUpperCase();
    }
    if (event.code.startsWith('Digit') && event.code.length === 6) {
      return event.code.slice(5);
    }
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) {
      return event.code;
    }
  }
  return normalizeHotkeyKey(event.key);
}

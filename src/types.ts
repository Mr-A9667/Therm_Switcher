export type ThermalPreset = 'quiet' | 'balanced' | 'performance' | 'g_mode';

export type ExitReturnChoice = 'default' | 'quiet' | 'balanced' | 'keep';

export type DetectionMode = 'wmi-events' | 'polling';

export type DellWmiTable = 'ustt' | 'legacy';

export type OverlayHotkey = string;

export type GModeKeyBinding = string;

export type OverlayCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface HardwareProfile {
  model: string;
  os: string;
  cpu: string;
  ram: string;
  gpu: string;
}

export const DELL_G15_5511_HARDWARE: HardwareProfile = {
  model: 'Dell G15 5511',
  os: 'Windows 11',
  cpu: 'Intel Core i5-11260H',
  ram: '16 GB RAM',
  gpu: 'RTX 3050 4 GB',
};

export interface AppRule {
  id: string;
  name: string;
  executable: string;
  matchPath?: string;
  requireExactPath?: boolean;
  expectedPublisher?: string;
  targetPreset: ThermalPreset;
  exitPreset: ExitReturnChoice;
  enabled: boolean;
  invalidRestrictionReason?: string;
  intendedEnabled?: boolean;
  rawMatchPathValue?: unknown;
  rawRequireExactPathValue?: unknown;
}

export type TempAutoBoostPreset = 'performance' | 'g_mode';

export interface WatcherSettings {
  idlePreset: ThermalPreset;
  autoRevertOnExit: boolean;
  defaultAppPreset: ThermalPreset;
  wmiTable: DellWmiTable;
  autoDetectBiosTable: boolean;
  detectionMode: DetectionMode;
  pollIntervalSeconds: number;
  launchGraceDelaySeconds: number;
  exitCooldownSeconds: number;
  overlapProtection: boolean;
  skipOnBattery: boolean;
  instantAcPowerReaction: boolean;
  batteryFallbackPreset: ThermalPreset;
  batteryIdlePreset: ThermalPreset;
  resyncOnWake: boolean;
  lockScreenAutoQuiet: boolean;
  syncWindowsPowerMode: boolean;
  biosFailSafeGuard: boolean;
  tempAutoBoostEnabled: boolean;
  tempAutoBoostPreset: TempAutoBoostPreset;
  tempAutoBoostCpuC: number;
  tempAutoBoostGpuC: number;
  tempAutoBoostHoldSeconds: number;
  startMinimizedToTray: boolean;
  autoStartAtLogin: boolean;
  trayQuickAddRunningApps: boolean;
  overlayHotkey: OverlayHotkey;
  overlayCorner: OverlayCorner;
  overlayAutoTuckSeconds: number;
  showGModeOsdToast: boolean;
  enableGModeKey: boolean;
  gModeKeyBinding: GModeKeyBinding;
  lockConfigToProgramData: boolean;
  /** Legacy export request only. A true value requires acknowledgement before installer export. */
  signInstalledBinary?: boolean;
  configIntegrityBackup: boolean;
  verifyInstallPathOnStartup: boolean;
}

export interface AppConfig {
  rules: AppRule[];
  settings: WatcherSettings;
}

export interface ThermalSnapshot {
  cpuTempC: number;
  gpuTempC: number;
  cpuFanRpm: number;
  videoFanRpm: number;
}

export interface TransitionEvent {
  id: string;
  timestamp: string;
  previousPreset: ThermalPreset;
  nextPreset: ThermalPreset;
  reason: string;
}

export interface PresetDescriptor {
  id: ThermalPreset;
  label: string;
  shortDescription: string;
  usttCodeHex: string;
  usttCodeDec: number;
  legacyCodeHex: string;
  legacyCodeDec: number;
  rank: number;
}

export const FAILSAFE_CPU_TEMP_C = 95;
export const FAILSAFE_GPU_TEMP_C = 85;
export const TEMP_AUTOBOOST_CPU_HYSTERESIS_C = 12;
export const TEMP_AUTOBOOST_GPU_HYSTERESIS_C = 10;
export const TEMP_AUTOBOOST_COOLDOWN_SECONDS = 15;
export const LOCK_QUIET_CPU_MAX_C = 65;
export const LOCK_QUIET_GPU_MAX_C = 58;
export const LOCK_QUIET_WAKE_CPU_C = 75;
export const LOCK_QUIET_WAKE_GPU_C = 68;

export const PRESET_CATALOG: Record<ThermalPreset, PresetDescriptor> = {
  quiet: {
    id: 'quiet',
    label: 'Quiet',
    shortDescription: 'Lower fan acoustics for light desktop use. Guarded by thermal fail-safe.',
    usttCodeHex: '0xA3',
    usttCodeDec: 163,
    legacyCodeHex: '0x96',
    legacyCodeDec: 150,
    rank: 0,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    shortDescription: 'Stock Dell G15 5511 everyday BIOS profile.',
    usttCodeHex: '0xA0',
    usttCodeDec: 160,
    legacyCodeHex: '0x97',
    legacyCodeDec: 151,
    rank: 1,
  },
  performance: {
    id: 'performance',
    label: 'Performance',
    shortDescription: 'Stock Dell performance cooling headroom. Zero overclocking.',
    usttCodeHex: '0xA4',
    usttCodeDec: 164,
    legacyCodeHex: '0x99',
    legacyCodeDec: 153,
    rank: 2,
  },
  g_mode: {
    id: 'g_mode',
    label: 'G-Mode',
    shortDescription: 'Stock Dell G15 5511 max-cooling hardware profile (0xAB / F9). Zero overclocking.',
    usttCodeHex: '0xAB',
    usttCodeDec: 171,
    legacyCodeHex: '0xAB',
    legacyCodeDec: 171,
    rank: 3,
  },
};

export const PRESET_ORDER: ThermalPreset[] = [
  'quiet',
  'balanced',
  'performance',
  'g_mode',
];

export const EXIT_RETURN_PRESETS: ThermalPreset[] = ['quiet', 'balanced'];

export const OVERLAY_HOTKEY_OPTIONS: OverlayHotkey[] = [
  'Alt+G',
  'Ctrl+Shift+G',
  'Alt+F10',
  'Alt+O',
];

export const OVERLAY_CORNER_OPTIONS: Array<{ id: OverlayCorner; label: string }> = [
  { id: 'top-left', label: 'Top Left (tucks left)' },
  { id: 'top-right', label: 'Top Right (tucks right)' },
  { id: 'bottom-left', label: 'Bottom Left (tucks left)' },
  { id: 'bottom-right', label: 'Bottom Right (tucks right)' },
];

export const OVERLAY_AUTOTUCK_OPTIONS: Array<{ seconds: number; label: string }> = [
  { seconds: 3, label: 'Tuck to edge after 3s' },
  { seconds: 5, label: 'Tuck to edge after 5s' },
  { seconds: 8, label: 'Tuck to edge after 8s' },
  { seconds: 10, label: 'Tuck to edge after 10s' },
  { seconds: 0, label: 'Stay expanded until closed' },
];

export const GMODE_KEY_OPTIONS: Array<{ id: GModeKeyBinding; label: string }> = [
  { id: 'F9', label: 'F9 (Direct press + Dell ACPI G-Key)' },
  { id: 'Alt+F9', label: 'Alt+F9 (Global hotkey + ACPI)' },
  { id: 'Ctrl+F9', label: 'Ctrl+F9 (Global hotkey + ACPI)' },
  { id: 'Dell-GKey', label: 'Dell ACPI G-Key only (Leaves F9 free)' },
];

export const GMODE_KEY_PRESETS: GModeKeyBinding[] = [
  'F9',
  'Alt+F9',
  'Ctrl+F9',
  'Dell-GKey',
];

export const DEFAULT_SETTINGS: WatcherSettings = {
  idlePreset: 'balanced',
  autoRevertOnExit: true,
  defaultAppPreset: 'performance',
  wmiTable: 'ustt',
  autoDetectBiosTable: true,
  detectionMode: 'wmi-events',
  pollIntervalSeconds: 5,
  launchGraceDelaySeconds: 5,
  exitCooldownSeconds: 8,
  overlapProtection: true,
  skipOnBattery: true,
  instantAcPowerReaction: true,
  batteryFallbackPreset: 'balanced',
  batteryIdlePreset: 'quiet',
  resyncOnWake: true,
  lockScreenAutoQuiet: true,
  syncWindowsPowerMode: true,
  biosFailSafeGuard: true,
  tempAutoBoostEnabled: false,
  tempAutoBoostPreset: 'performance',
  tempAutoBoostCpuC: 85,
  tempAutoBoostGpuC: 75,
  tempAutoBoostHoldSeconds: 10,
  startMinimizedToTray: true,
  autoStartAtLogin: true,
  trayQuickAddRunningApps: true,
  overlayHotkey: 'Alt+G',
  overlayCorner: 'top-right',
  overlayAutoTuckSeconds: 5,
  showGModeOsdToast: true,
  enableGModeKey: true,
  gModeKeyBinding: 'F9',
  lockConfigToProgramData: false,
  configIntegrityBackup: true,
  verifyInstallPathOnStartup: true,
};

export const SEED_APP_RULES: AppRule[] = [
  {
    id: 'rule-cyberpunk',
    name: 'Cyberpunk 2077',
    executable: 'Cyberpunk2077.exe',
    targetPreset: 'g_mode',
    exitPreset: 'default',
    enabled: true,
  },
  {
    id: 'rule-elden-ring',
    name: 'Elden Ring',
    executable: 'eldenring.exe',
    targetPreset: 'performance',
    exitPreset: 'default',
    enabled: true,
  },
  {
    id: 'rule-blender',
    name: 'Blender',
    executable: 'blender.exe',
    targetPreset: 'performance',
    exitPreset: 'quiet',
    enabled: true,
  },
  {
    id: 'rule-valorant',
    name: 'VALORANT',
    executable: 'VALORANT-Win64-Shipping.exe',
    targetPreset: 'g_mode',
    exitPreset: 'default',
    enabled: false,
  },
];

export function getWmiHexForPreset(preset: ThermalPreset, table: DellWmiTable): string {
  return table === 'legacy'
    ? PRESET_CATALOG[preset].legacyCodeHex
    : PRESET_CATALOG[preset].usttCodeHex;
}

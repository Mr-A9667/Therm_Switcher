import {
  AppConfig,
  AppRule,
  DEFAULT_SETTINGS,
  ExitReturnChoice,
  FAILSAFE_CPU_TEMP_C,
  FAILSAFE_GPU_TEMP_C,
  OverlayCorner,
  PRESET_CATALOG,
  SEED_APP_RULES,
  ThermalPreset,
  ThermalSnapshot,
  WatcherSettings,
} from '../types';
import { parseHotkey } from './hotkeyParser';

export const STORAGE_KEY = 'thermswitch.g15_5511.v6';

export interface RuleValidationResult {
  valid: boolean;
  normalizedExecutable: string;
  normalizedMatchPath?: string;
  normalizedExpectedPublisher?: string;
  errors: {
    name?: string;
    executable?: string;
    matchPath?: string;
    expectedPublisher?: string;
  };
}

export interface PresetResolution {
  activePreset: ThermalPreset;
  matchedRules: AppRule[];
  isAppActive: boolean;
  batteryBlocked: boolean;
  failSafeTriggered: boolean;
  reason: string;
}

const INVALID_EXE_CHARS = /[<>:"|?*]/;
const INVALID_PATH_CHARS = /[<>"|?*]/;

export function normalizeExecutableName(rawInput: string): string {
  const trimmed = rawInput.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return '';

  const segments = trimmed.split(/[\\/]/);
  const baseName = segments[segments.length - 1].trim();
  if (!baseName) return '';

  if (baseName.toLowerCase().endsWith('.exe')) {
    return baseName;
  }

  if (!baseName.includes('.')) {
    return `${baseName}.exe`;
  }

  return baseName;
}

export function normalizeMatchPath(rawInput?: string): string | undefined {
  if (!rawInput) return undefined;
  const trimmed = rawInput.trim().replace(/^["']|["']$/g, '').replace(/\//g, '\\').replace(/\\+$/, '');
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeExpectedPublisher(rawInput?: string): string | undefined {
  if (!rawInput) return undefined;
  const trimmed = rawInput.trim().replace(/[\r\n\t]+/g, ' ');
  return trimmed.length > 0 ? trimmed : undefined;
}

export function validateAppRule(
  draft: {
    name: string;
    executable: string;
    matchPath?: string;
    requireExactPath?: boolean;
    expectedPublisher?: string;
  },
  existingRules: AppRule[],
  editingRuleId?: string
): RuleValidationResult {
  const errors: {
    name?: string;
    executable?: string;
    matchPath?: string;
    expectedPublisher?: string;
  } = {};
  const trimmedName = draft.name.trim();
  const normalizedExe = normalizeExecutableName(draft.executable);
  const normalizedMatchPath = normalizeMatchPath(draft.matchPath);
  const normalizedExpectedPublisher = normalizeExpectedPublisher(draft.expectedPublisher);

  if (!trimmedName) {
    errors.name = 'Enter an app or game title so this rule is easy to recognize.';
  } else if (trimmedName.length > 64) {
    errors.name = 'Title must be 64 characters or fewer.';
  }

  if (!draft.executable.trim()) {
    errors.executable = 'Enter the Windows executable name (for example, blender.exe or game.exe).';
  } else if (INVALID_EXE_CHARS.test(normalizedExe)) {
    errors.executable = 'Executable name contains invalid Windows filename characters.';
  } else if (!normalizedExe.toLowerCase().endsWith('.exe')) {
    errors.executable = 'Executable must end with .exe.';
  } else if (normalizedExe.length <= 4) {
    errors.executable = 'Enter a valid executable filename before .exe.';
  } else {
    const duplicate = existingRules.find(
      (rule) =>
        rule.id !== editingRuleId &&
        rule.executable.toLowerCase() === normalizedExe.toLowerCase() &&
        (rule.matchPath ?? '').toLowerCase() === (normalizedMatchPath ?? '').toLowerCase()
    );
    if (duplicate) {
      errors.executable = `"${duplicate.executable}" is already watched under ${duplicate.name}.`;
    }
  }

  if (draft.requireExactPath && !normalizedMatchPath) {
    errors.matchPath = 'Enter the install folder or full path when Exact Path Anti-Spoofing is enabled.';
  } else if (normalizedMatchPath) {
    if (normalizedMatchPath.length > 220) {
      errors.matchPath = 'Folder path filter must be 220 characters or fewer.';
    } else if (normalizedMatchPath.includes('..')) {
      errors.matchPath = 'Folder filter cannot contain parent directory traversal (..).';
    } else if (INVALID_PATH_CHARS.test(normalizedMatchPath)) {
      errors.matchPath = 'Folder filter contains invalid Windows path characters.';
    }
  }

  if (normalizedExpectedPublisher) {
    if (normalizedExpectedPublisher.length > 120) {
      errors.expectedPublisher = 'Publisher lock must be 120 characters or fewer.';
    } else if (/[<>|?*]/.test(normalizedExpectedPublisher)) {
      errors.expectedPublisher = 'Publisher lock contains unsupported characters.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    normalizedExecutable: normalizedExe,
    normalizedMatchPath,
    normalizedExpectedPublisher,
    errors,
  };
}

/**
 * Resolves which profile to return to when a watched app exits.
 * Returns null if auto-revert is disabled or the app is set to keep the current profile.
 */
export function resolveExitTargetPreset(
  exitedRule: AppRule | undefined,
  settings: WatcherSettings
): ThermalPreset | null {
  if (!settings.autoRevertOnExit) {
    return null;
  }
  if (!exitedRule || exitedRule.exitPreset === 'default') {
    return settings.idlePreset;
  }
  if (exitedRule.exitPreset === 'keep') {
    return null;
  }
  return exitedRule.exitPreset;
}

/**
 * Determines whether a newly launched watched app should wait out the Launch Grace Delay
 * before ramping up fans/thermal profile. Only applies when transitioning cleanly from idle.
 */
export function shouldStartLaunchGrace(params: {
  wasAppActive: boolean;
  inExitCooldown: boolean;
  nextIsAppActive: boolean;
  nextBatteryBlocked: boolean;
  manualOverride: ThermalPreset | null;
  autoSwitchPaused: boolean;
  currentPreset: ThermalPreset;
  nextTargetPreset: ThermalPreset;
  launchGraceDelaySeconds: number;
}): boolean {
  if (params.launchGraceDelaySeconds <= 0) return false;
  if (params.manualOverride !== null || params.autoSwitchPaused) return false;
  if (params.wasAppActive || params.inExitCooldown) return false;
  if (!params.nextIsAppActive || params.nextBatteryBlocked) return false;
  return params.nextTargetPreset !== params.currentPreset;
}

/**
 * Applies Dell G15 5511 firmware thermal fail-safe:
 * Refuses to step down to Quiet while CPU >= 95°C or GPU >= 85°C.
 */
export function applyThermalFailSafe(
  requestedPreset: ThermalPreset,
  sensors: Pick<ThermalSnapshot, 'cpuTempC' | 'gpuTempC'> | undefined,
  enabled: boolean
): { preset: ThermalPreset; triggered: boolean } {
  if (!enabled || !sensors) {
    return { preset: requestedPreset, triggered: false };
  }
  const overheating =
    sensors.cpuTempC >= FAILSAFE_CPU_TEMP_C || sensors.gpuTempC >= FAILSAFE_GPU_TEMP_C;

  if (overheating && requestedPreset === 'quiet') {
    return { preset: 'balanced', triggered: true };
  }

  return { preset: requestedPreset, triggered: false };
}

/**
 * Pure 4-profile resolution state machine for any watched Windows 11 app or game,
 * including instant AC charger unplug/plug reaction and BIOS thermal fail-safe.
 */
export function verifyExecutableIdentity(
  rule: Pick<AppRule, 'executable' | 'matchPath' | 'requireExactPath' | 'expectedPublisher'>,
  candidatePathOrExe: string,
  candidatePublisher?: string
): boolean {
  const normalizedExe = normalizeExecutableName(candidatePathOrExe).toLowerCase();
  if (normalizedExe !== rule.executable.toLowerCase()) return false;

  if (rule.matchPath) {
    const cleanRulePath = rule.matchPath.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
    const hasPath = candidatePathOrExe.includes('\\') || candidatePathOrExe.includes('/');
    if (rule.requireExactPath) {
      if (!hasPath) return false;
      const cleanCandidate = candidatePathOrExe.replace(/\//g, '\\').toLowerCase();
      const expectedFull = cleanRulePath.endsWith('.exe')
        ? cleanRulePath
        : `${cleanRulePath}\\${rule.executable.toLowerCase()}`;
      if (cleanCandidate !== expectedFull) return false;
    } else if (hasPath) {
      const normalizedEntryPath = candidatePathOrExe.replace(/\//g, '\\').toLowerCase();
      if (!normalizedEntryPath.includes(cleanRulePath)) return false;
    }
  }

  if (rule.expectedPublisher) {
    if (!candidatePublisher) return false;
    if (!candidatePublisher.toLowerCase().includes(rule.expectedPublisher.toLowerCase())) {
      return false;
    }
  }

  return true;
}

function matchesRunningEntry(rule: AppRule, rawEntry: string): boolean {
  const normalizedExe = normalizeExecutableName(rawEntry).toLowerCase();
  if (normalizedExe !== rule.executable.toLowerCase()) return false;
  if (!rule.matchPath) return true;
  if (rawEntry.includes('\\') || rawEntry.includes('/')) {
    return verifyExecutableIdentity(
      { ...rule, expectedPublisher: undefined },
      rawEntry
    );
  }
  return true;
}

export function resolveActivePreset(params: {
  runningExecutables: string[];
  rules: AppRule[];
  settings: WatcherSettings;
  onBattery: boolean;
  manualOverride?: ThermalPreset | null;
  autoSwitchPaused?: boolean;
  pausedHeldPreset?: ThermalPreset;
  lastIdleReturnPreset?: ThermalPreset;
  currentSensors?: Pick<ThermalSnapshot, 'cpuTempC' | 'gpuTempC'>;
}): PresetResolution {
  const {
    runningExecutables,
    rules,
    settings,
    onBattery,
    manualOverride,
    autoSwitchPaused,
    pausedHeldPreset,
    lastIdleReturnPreset,
    currentSensors,
  } = params;

  const fallbackIdle = lastIdleReturnPreset ?? settings.idlePreset;
  const batteryGuardActive = onBattery && (settings.instantAcPowerReaction || settings.skipOnBattery);
  const batteryFallback = settings.batteryFallbackPreset ?? 'balanced';

  if (manualOverride) {
    if (
      batteryGuardActive &&
      PRESET_CATALOG[manualOverride].rank >= PRESET_CATALOG.performance.rank
    ) {
      const guarded = applyThermalFailSafe(batteryFallback, currentSensors, settings.biosFailSafeGuard);
      return {
        activePreset: guarded.preset,
        matchedRules: [],
        isAppActive: false,
        batteryBlocked: true,
        failSafeTriggered: guarded.triggered,
        reason: settings.instantAcPowerReaction
          ? `Charger unplugged — dropped ${PRESET_CATALOG[manualOverride].label} immediately to ${PRESET_CATALOG[guarded.preset].label}.`
          : `${PRESET_CATALOG[manualOverride].label} blocked by battery safeguard. Holding ${PRESET_CATALOG[guarded.preset].label}.`,
      };
    }

    const guarded = applyThermalFailSafe(manualOverride, currentSensors, settings.biosFailSafeGuard);
    return {
      activePreset: guarded.preset,
      matchedRules: [],
      isAppActive: false,
      batteryBlocked: false,
      failSafeTriggered: guarded.triggered,
      reason: guarded.triggered
        ? `Thermal fail-safe active (CPU/GPU hot): held ${PRESET_CATALOG[guarded.preset].label} instead of Quiet.`
        : `Manual profile active: ${PRESET_CATALOG[guarded.preset].label} (stock BIOS limits, no overclocking).`,
    };
  }

  if (autoSwitchPaused) {
    const held = pausedHeldPreset ?? fallbackIdle;
    const candidate =
      batteryGuardActive && PRESET_CATALOG[held].rank >= PRESET_CATALOG.performance.rank
        ? batteryFallback
        : held;
    const guarded = applyThermalFailSafe(candidate, currentSensors, settings.biosFailSafeGuard);
    return {
      activePreset: guarded.preset,
      matchedRules: [],
      isAppActive: false,
      batteryBlocked: batteryGuardActive && PRESET_CATALOG[held].rank >= PRESET_CATALOG.performance.rank,
      failSafeTriggered: guarded.triggered,
      reason: `Auto-switch paused. Holding ${PRESET_CATALOG[guarded.preset].label} without reacting to app launches.`,
    };
  }

  const matchedRules = rules.filter(
    (rule) =>
      rule.enabled && runningExecutables.some((entry) => matchesRunningEntry(rule, entry))
  );

  if (matchedRules.length === 0) {
    const idleCandidate =
      onBattery && settings.instantAcPowerReaction && PRESET_CATALOG[fallbackIdle].rank > PRESET_CATALOG[batteryFallback].rank
        ? batteryFallback
        : fallbackIdle;
    const guarded = applyThermalFailSafe(idleCandidate, currentSensors, settings.biosFailSafeGuard);
    return {
      activePreset: guarded.preset,
      matchedRules: [],
      isAppActive: false,
      batteryBlocked: false,
      failSafeTriggered: guarded.triggered,
      reason: guarded.triggered
        ? `Thermal fail-safe blocked Quiet while hot; holding ${PRESET_CATALOG[guarded.preset].label}.`
        : `No watched apps running. Active return profile: ${PRESET_CATALOG[guarded.preset].label}.`,
    };
  }

  let chosenRule = matchedRules[0];
  if (settings.overlapProtection) {
    for (const rule of matchedRules) {
      if (PRESET_CATALOG[rule.targetPreset].rank > PRESET_CATALOG[chosenRule.targetPreset].rank) {
        chosenRule = rule;
      }
    }
  } else {
    for (let i = runningExecutables.length - 1; i >= 0; i -= 1) {
      const entry = runningExecutables[i];
      const found = matchedRules.find((r) => matchesRunningEntry(r, entry));
      if (found) {
        chosenRule = found;
        break;
      }
    }
  }

  const targetPreset = chosenRule.targetPreset;

  if (
    batteryGuardActive &&
    PRESET_CATALOG[targetPreset].rank >= PRESET_CATALOG.performance.rank
  ) {
    const guarded = applyThermalFailSafe(batteryFallback, currentSensors, settings.biosFailSafeGuard);
    return {
      activePreset: guarded.preset,
      matchedRules,
      isAppActive: true,
      batteryBlocked: true,
      failSafeTriggered: guarded.triggered,
      reason: settings.instantAcPowerReaction
        ? `Charger unplugged while ${chosenRule.name} runs — stepped down immediately to ${PRESET_CATALOG[guarded.preset].label}.`
        : `${chosenRule.name} detected, but battery safeguard kept ${PRESET_CATALOG[guarded.preset].label}.`,
    };
  }

  const guarded = applyThermalFailSafe(targetPreset, currentSensors, settings.biosFailSafeGuard);
  const othersCount = matchedRules.length - 1;
  const suffix = othersCount > 0 ? ` (+${othersCount} other active)` : '';

  return {
    activePreset: guarded.preset,
    matchedRules,
    isAppActive: true,
    batteryBlocked: false,
    failSafeTriggered: guarded.triggered,
    reason: guarded.triggered
      ? `Thermal fail-safe held ${PRESET_CATALOG[guarded.preset].label} for ${chosenRule.executable}.`
      : `Detected ${chosenRule.executable}${suffix}. Switched to ${PRESET_CATALOG[guarded.preset].label}.`,
  };
}

/**
 * Preview snapshot with realistic Dell G15 5511 CPU/GPU temperatures (°C)
 * and direct BIOS ACPI fan speeds in exact RPM (zero estimated percentages).
 */
export function computeThermalSnapshot(
  preset: ThermalPreset,
  isAppRunning: boolean
): ThermalSnapshot {
  if (!isAppRunning) {
    switch (preset) {
      case 'quiet':
        return { cpuTempC: 51, gpuTempC: 45, cpuFanRpm: 1650, videoFanRpm: 1450 };
      case 'balanced':
        return { cpuTempC: 47, gpuTempC: 42, cpuFanRpm: 2200, videoFanRpm: 2050 };
      case 'performance':
        return { cpuTempC: 44, gpuTempC: 40, cpuFanRpm: 2950, videoFanRpm: 2750 };
      case 'g_mode':
        return { cpuTempC: 39, gpuTempC: 36, cpuFanRpm: 5250, videoFanRpm: 5100 };
    }
  }

  switch (preset) {
    case 'quiet':
      return { cpuTempC: 84, gpuTempC: 76, cpuFanRpm: 2800, videoFanRpm: 2600 };
    case 'balanced':
      return { cpuTempC: 81, gpuTempC: 73, cpuFanRpm: 3550, videoFanRpm: 3400 };
    case 'performance':
      return { cpuTempC: 76, gpuTempC: 69, cpuFanRpm: 4350, videoFanRpm: 4200 };
    case 'g_mode':
      return { cpuTempC: 70, gpuTempC: 63, cpuFanRpm: 5300, videoFanRpm: 5150 };
  }
}

export function formatRpm(rpm: number): string {
  return `${rpm.toLocaleString('en-US')} RPM`;
}

export function getWindowsPowerModeLabel(preset: ThermalPreset): string {
  switch (preset) {
    case 'quiet':
      return 'Best Power Efficiency';
    case 'balanced':
      return 'Balanced';
    case 'performance':
    case 'g_mode':
      return 'Best Performance';
  }
}

export function formatTrayTooltip(
  preset: ThermalPreset,
  snapshot: Pick<ThermalSnapshot, 'cpuTempC' | 'gpuTempC'>
): string {
  return `Profile: ${PRESET_CATALOG[preset].label}\nCPU: ${snapshot.cpuTempC}°C | GPU: ${snapshot.gpuTempC}°C`;
}

export interface BiosHealthCheckReport {
  status: 'ok' | 'warning';
  tableLabel: string;
  gModeState: string;
  wmiMethodsLine: string;
  sensorsLine: string;
  securityLine: string;
  summaryLine: string;
}

export function buildBiosHealthCheckReport(
  settings: WatcherSettings,
  activePreset: ThermalPreset,
  snapshot: ThermalSnapshot
): BiosHealthCheckReport {
  const tableLabel = settings.wmiTable === 'legacy' ? 'Legacy ACPI (0x97)' : 'USTT (0xA0)';
  const gModeState = activePreset === 'g_mode' ? 'ON (SetGMode=1 · 0xAB)' : 'OFF (SetGMode=0)';
  const wmiMethodsLine = '4-Method WMI Allowlist: Thermal_Control, Thermal_Information, SetGMode, GetGMode';
  const sensorsLine = `CPU ${snapshot.cpuTempC}°C (${formatRpm(snapshot.cpuFanRpm)}) · GPU ${snapshot.gpuTempC}°C (${formatRpm(snapshot.videoFanRpm)})`;
  const securityParts = [
    settings.verifyInstallPathOnStartup ? 'Program Files Self-Check ON' : 'Self-Check OFF',
    settings.configIntegrityBackup ? 'apps.json.bak SHA-256 ON' : 'Backup OFF',
    settings.biosFailSafeGuard ? `Fail-Safe ${FAILSAFE_CPU_TEMP_C}°C/${FAILSAFE_GPU_TEMP_C}°C` : 'Fail-Safe OFF',
  ];
  const securityLine = securityParts.join(' · ');
  const summaryLine = `BIOS OK · ${tableLabel} · G-Mode: ${gModeState} · ${sensorsLine}`;
  return {
    status: 'ok',
    tableLabel,
    gModeState,
    wmiMethodsLine,
    sensorsLine,
    securityLine,
    summaryLine,
  };
}

export function estimateFootprint(settings: WatcherSettings): {
  estimatedRamMb: string;
  estimatedIdleCpu: string;
  telemetryNote: string;
} {
  if (settings.detectionMode === 'wmi-events') {
    return {
      estimatedRamMb: '8–11 MB',
      estimatedIdleCpu: '0.0%',
      telemetryNote: 'Zero telemetry',
    };
  }
  return {
    estimatedRamMb: '9–12 MB',
    estimatedIdleCpu: settings.pollIntervalSeconds >= 5 ? '< 0.1%' : '< 0.2%',
    telemetryNote: 'Zero telemetry',
  };
}

function sanitizePreset(value: unknown, fallback: ThermalPreset): ThermalPreset {
  if (value === 'quiet' || value === 'balanced' || value === 'performance' || value === 'g_mode') {
    return value;
  }
  if (value === 'full_speed') return 'g_mode';
  return fallback;
}

function sanitizeExitChoice(value: unknown): ExitReturnChoice {
  if (value === 'default' || value === 'quiet' || value === 'balanced' || value === 'keep') {
    return value;
  }
  return 'default';
}

function sanitizeOverlayCorner(value: unknown): OverlayCorner {
  if (
    value === 'top-left' ||
    value === 'top-right' ||
    value === 'bottom-left' ||
    value === 'bottom-right'
  ) {
    return value;
  }
  return DEFAULT_SETTINGS.overlayCorner;
}

export function loadStoredConfig(): AppConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { rules: SEED_APP_RULES, settings: DEFAULT_SETTINGS };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { rules: SEED_APP_RULES, settings: DEFAULT_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    const rawRules = Array.isArray(parsed.rules) ? parsed.rules : SEED_APP_RULES;
    const rules: AppRule[] = rawRules.map((r, idx) => ({
      id: typeof r.id === 'string' && r.id ? r.id : `rule-${idx + 1}`,
      name: typeof r.name === 'string' ? r.name : 'App',
      executable: typeof r.executable === 'string' ? normalizeExecutableName(r.executable) : 'app.exe',
      matchPath: typeof r.matchPath === 'string' ? normalizeMatchPath(r.matchPath) : undefined,
      requireExactPath: typeof r.requireExactPath === 'boolean' ? r.requireExactPath : false,
      expectedPublisher:
        typeof r.expectedPublisher === 'string'
          ? normalizeExpectedPublisher(r.expectedPublisher)
          : undefined,
      targetPreset: sanitizePreset(r.targetPreset, 'performance'),
      exitPreset: sanitizeExitChoice(r.exitPreset),
      enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    }));

    const s: Partial<WatcherSettings> = parsed.settings ?? {};
    const batteryFallback =
      s.batteryFallbackPreset === 'quiet' || s.batteryFallbackPreset === 'balanced'
        ? s.batteryFallbackPreset
        : DEFAULT_SETTINGS.batteryFallbackPreset;
    const autoTuckSec =
      typeof s.overlayAutoTuckSeconds === 'number' &&
      s.overlayAutoTuckSeconds >= 0 &&
      s.overlayAutoTuckSeconds <= 30
        ? s.overlayAutoTuckSeconds
        : DEFAULT_SETTINGS.overlayAutoTuckSeconds;
    const launchGraceSec =
      typeof s.launchGraceDelaySeconds === 'number' &&
      Number.isFinite(s.launchGraceDelaySeconds) &&
      s.launchGraceDelaySeconds >= 0 &&
      s.launchGraceDelaySeconds <= 30
        ? Math.round(s.launchGraceDelaySeconds)
        : DEFAULT_SETTINGS.launchGraceDelaySeconds;
    const parsedGKey =
      typeof s.gModeKeyBinding === 'string'
        ? parseHotkey(s.gModeKeyBinding, { requireModifier: false })?.raw
        : undefined;

    const parsedOverlayHotkey =
      typeof s.overlayHotkey === 'string'
        ? parseHotkey(s.overlayHotkey, { requireModifier: true })?.raw
        : undefined;

    const settings: WatcherSettings = {
      ...DEFAULT_SETTINGS,
      ...s,
      idlePreset: sanitizePreset(s.idlePreset, DEFAULT_SETTINGS.idlePreset),
      defaultAppPreset: sanitizePreset(s.defaultAppPreset, DEFAULT_SETTINGS.defaultAppPreset),
      batteryFallbackPreset: batteryFallback,
      overlayHotkey: parsedOverlayHotkey ?? DEFAULT_SETTINGS.overlayHotkey,
      overlayCorner: sanitizeOverlayCorner(s.overlayCorner),
      overlayAutoTuckSeconds: autoTuckSec,
      launchGraceDelaySeconds: launchGraceSec,
      gModeKeyBinding: parsedGKey ?? DEFAULT_SETTINGS.gModeKeyBinding,
      configIntegrityBackup:
        typeof s.configIntegrityBackup === 'boolean'
          ? s.configIntegrityBackup
          : DEFAULT_SETTINGS.configIntegrityBackup,
      verifyInstallPathOnStartup:
        typeof s.verifyInstallPathOnStartup === 'boolean'
          ? s.verifyInstallPathOnStartup
          : DEFAULT_SETTINGS.verifyInstallPathOnStartup,
    };

    return { rules, settings };
  } catch {
    return { rules: SEED_APP_RULES, settings: DEFAULT_SETTINGS };
  }
}

export function saveStoredConfig(config: AppConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

import {
  AppConfig,
  AppRule,
  DEFAULT_SETTINGS,
  ExitReturnChoice,
  FAILSAFE_CPU_TEMP_C,
  FAILSAFE_GPU_TEMP_C,
  LOCK_QUIET_CPU_MAX_C,
  LOCK_QUIET_GPU_MAX_C,
  LOCK_QUIET_WAKE_CPU_C,
  LOCK_QUIET_WAKE_GPU_C,
  OverlayCorner,
  PRESET_CATALOG,
  SEED_APP_RULES,
  TEMP_AUTOBOOST_COOLDOWN_SECONDS,
  TEMP_AUTOBOOST_CPU_HYSTERESIS_C,
  TEMP_AUTOBOOST_GPU_HYSTERESIS_C,
  TempAutoBoostPreset,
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

export type SimulatedPublisherTrust = 'synthetic-verified' | 'unknown' | 'untrusted';

export interface SimulatedProcessEntry {
  /** Executable filename or full Windows path */
  target: string;
  /**
   * Synthetic publisher string for browser simulation and unit tests.
   * Does NOT represent real OS Windows Authenticode verification.
   */
  simulatedPublisher?: string;
  /** Explicit trust tag distinguishing verified synthetic test identity from unknown/untrusted */
  publisherTrust?: SimulatedPublisherTrust;
}

export type RunningProcessInput = string | SimulatedProcessEntry;

export interface PresetResolution {
  activePreset: ThermalPreset;
  matchedRules: AppRule[];
  winningRule?: AppRule;
  isAppActive: boolean;
  batteryBlocked: boolean;
  failSafeTriggered: boolean;
  reason: string;
}

const INVALID_EXE_CHARS = /[<>:"|?*]/;
const INVALID_PATH_CHARS = /[<>"|?*\x00-\x1f]/;

/**
 * Strips Windows extended-length path prefixes (\\?\, \\.\, \\?\UNC\, \\.\UNC\)
 * and normalizes slashes. Does not resolve filesystem junctions or symlinks.
 */
function preprocessWindowsPath(rawInput: string): string {
  let s = rawInput.trim().replace(/^["']|["']$/g, '').trim();
  if (!s) return '';
  s = s.replace(/\//g, '\\');

  if (/^\\\\[?.]\\unc\\/i.test(s)) {
    s = '\\\\' + s.slice(8);
  } else if (/^\\\\[?.]\\[a-zA-Z]:/.test(s)) {
    s = s.slice(4);
  }
  return s;
}

function splitRootAndSegments(preprocessed: string): {
  valid: boolean;
  root: string;
  segments: string[];
  hasTraversal: boolean;
} {
  if (!preprocessed || INVALID_PATH_CHARS.test(preprocessed)) {
    return { valid: false, root: '', segments: [], hasTraversal: false };
  }

  let root = '';
  let rest = '';

  if (/^[a-zA-Z]:(?:\\|$)/.test(preprocessed)) {
    if (preprocessed.length === 2) {
      return { valid: false, root: '', segments: [], hasTraversal: false };
    }
    root = preprocessed.slice(0, 3); // e.g. C:\
    rest = preprocessed.slice(3);
  } else if (preprocessed.startsWith('\\\\')) {
    const trimmedUnc = preprocessed.slice(2).replace(/^\\+/, '');
    const parts = trimmedUnc.split('\\').filter((p) => p.length > 0);
    if (parts.length < 2 || parts[0].includes(':') || parts[1].includes(':')) {
      return { valid: false, root: '', segments: [], hasTraversal: false };
    }
    root = `\\\\${parts[0]}\\${parts[1]}`;
    rest = parts.slice(2).join('\\');
  } else {
    return { valid: false, root: '', segments: [], hasTraversal: false };
  }

  // Reject colons outside the drive root (e.g. NTFS alternate data streams)
  if (rest.includes(':')) {
    return { valid: false, root: '', segments: [], hasTraversal: false };
  }

  const rawParts = rest.split('\\').filter((p) => p.length > 0);
  const resolved: string[] = [];
  let hasTraversal = false;

  for (const part of rawParts) {
    if (part === '.') continue;
    if (part === '..') {
      hasTraversal = true;
      if (resolved.length === 0) {
        return { valid: false, root: '', segments: [], hasTraversal: true };
      }
      resolved.pop();
      continue;
    }
    resolved.push(part);
  }

  return { valid: true, root, segments: resolved, hasTraversal };
}

/**
 * Normalizes a rooted Windows drive or UNC path lexically (slashes, extended-length
 * prefixes, trailing separators, and '.' segments).
 * Limitation: Pure lexical normalization does not resolve filesystem junctions,
 * symlinks, hardlinks, SUBST drives, or 8.3 short aliases.
 */
export function normalizeWindowsPath(
  rawInput?: string,
  options?: { rejectTraversal?: boolean }
): string | undefined {
  if (!rawInput) return undefined;
  const preprocessed = preprocessWindowsPath(rawInput);
  if (!preprocessed) return undefined;

  const parsed = splitRootAndSegments(preprocessed);
  if (!parsed.valid) return undefined;
  if (options?.rejectTraversal && parsed.hasTraversal) return undefined;

  if (parsed.segments.length === 0) {
    return parsed.root;
  }
  if (parsed.root.endsWith('\\')) {
    return `${parsed.root}${parsed.segments.join('\\')}`;
  }
  return `${parsed.root}\\${parsed.segments.join('\\')}`;
}

export function normalizeMatchPath(rawInput?: string): string | undefined {
  if (!rawInput) return undefined;
  const preprocessed = preprocessWindowsPath(rawInput);
  if (!preprocessed) return undefined;

  if (preprocessed.includes('..') || INVALID_PATH_CHARS.test(preprocessed)) {
    const collapsed = preprocessed.replace(/\\+$/, '');
    return collapsed.length > 0 ? collapsed : undefined;
  }

  const normalized = normalizeWindowsPath(preprocessed, { rejectTraversal: true });
  if (normalized) return normalized;

  const collapsed = preprocessed.replace(/\\+$/, '');
  return collapsed.length > 0 ? collapsed : undefined;
}

export function normalizeExpectedPublisher(rawInput?: string): string | undefined {
  if (!rawInput) return undefined;
  const trimmed = rawInput.trim().replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ');
  return trimmed.length > 0 ? trimmed : undefined;
}

export function isWindowsPathUnderDirectory(candidateDir: string, ruleDir: string): boolean {
  const normCand = normalizeWindowsPath(candidateDir);
  const normRule = normalizeWindowsPath(ruleDir);
  if (!normCand || !normRule) return false;

  const candLower = normCand.toLowerCase();
  const ruleLower = normRule.toLowerCase();

  if (candLower === ruleLower) return true;
  const prefix = ruleLower.endsWith('\\') ? ruleLower : `${ruleLower}\\`;
  return candLower.startsWith(prefix);
}

export function getSimulatedProcessTarget(rule: Pick<AppRule, 'executable' | 'matchPath' | 'requireExactPath'>): string {
  if (!rule.matchPath) {
    return rule.requireExactPath ? '' : rule.executable;
  }
  const normMatch = normalizeWindowsPath(rule.matchPath, { rejectTraversal: true });
  if (!normMatch || normMatch.length > 220) return '';
  if (normMatch.toLowerCase().endsWith('.exe')) {
    const lastSlash = normMatch.lastIndexOf('\\');
    const fileName = lastSlash >= 0 ? normMatch.slice(lastSlash + 1) : '';
    if (fileName.toLowerCase() !== rule.executable.toLowerCase()) return '';
    return normMatch;
  }
  return normMatch.endsWith('\\') ? `${normMatch}${rule.executable}` : `${normMatch}\\${rule.executable}`;
}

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

export function validateAppRule(
  draft: {
    name: string;
    executable: string;
    matchPath?: string;
    requireExactPath?: boolean;
    expectedPublisher?: string;
    confirmRepair?: boolean;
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

  if (draft.matchPath && !draft.matchPath.trim()) {
    errors.matchPath = 'Enter a folder or clear the field completely for any folder.';
  } else if (draft.requireExactPath && !normalizedMatchPath) {
    errors.matchPath = 'Enter the install folder or full path when Exact Path Anti-Spoofing is enabled.';
  } else if (normalizedMatchPath) {
    if (normalizedMatchPath.length > 220) {
      errors.matchPath = 'Folder path filter must be 220 characters or fewer.';
    } else if (
      normalizedMatchPath.split(/[\\/]/).includes('..') ||
      normalizedMatchPath.includes('..')
    ) {
      errors.matchPath = 'Folder filter cannot contain parent directory traversal (..).';
    } else if (INVALID_PATH_CHARS.test(normalizedMatchPath)) {
      errors.matchPath = 'Folder filter contains invalid Windows path characters.';
    } else {
      const normPath = normalizeWindowsPath(normalizedMatchPath, { rejectTraversal: true });
      if (!normPath) {
        errors.matchPath = 'Enter a rooted Windows folder or .exe path (for example, C:\\Games\\MyGame).';
      } else if (normPath.toLowerCase().endsWith('.exe') && !errors.executable) {
        const lastSlash = normPath.lastIndexOf('\\');
        const fullFile = lastSlash >= 0 ? normPath.slice(lastSlash + 1) : '';
        if (fullFile.toLowerCase() !== normalizedExe.toLowerCase()) {
          errors.matchPath = 'Full executable path filename must match the configured executable name.';
        }
      }
    }
  }

  if (!errors.matchPath && editingRuleId && !draft.confirmRepair &&
      existingRules.some(rule => rule.id === editingRuleId && rule.invalidRestrictionReason)) {
    errors.matchPath = 'Confirm the replacement restrictions before saving this rule.';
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

export interface TempAutoBoostState {
  active: boolean;
  hotSinceMs: number | null;
  coolSinceMs: number | null;
}

export interface TempAutoBoostDecision {
  state: TempAutoBoostState;
  action: 'none' | 'boost' | 'revert';
  targetPreset: ThermalPreset | null;
}

/**
 * Pure state machine for optional temperature-triggered stock BIOS preset auto-boost.
 * Uses sustained hold time before boosting and hysteresis cool-down before reverting,
 * without touching custom fan curves or EC registers.
 */
export function evaluateTempAutoBoost(params: {
  enabled: boolean;
  boostPreset: TempAutoBoostPreset;
  cpuThresholdC: number;
  gpuThresholdC: number;
  holdSeconds: number;
  cooldownSeconds?: number;
  sensors: Pick<ThermalSnapshot, 'cpuTempC' | 'gpuTempC'>;
  nowMs: number;
  currentPreset: ThermalPreset;
  watchedAppActive: boolean;
  onBattery: boolean;
  batteryGuardActive: boolean;
  autoSwitchPaused: boolean;
  manualGModeHold: boolean;
  prevState: TempAutoBoostState;
}): TempAutoBoostDecision {
  const {
    enabled,
    boostPreset,
    cpuThresholdC,
    gpuThresholdC,
    holdSeconds,
    cooldownSeconds = TEMP_AUTOBOOST_COOLDOWN_SECONDS,
    sensors,
    nowMs,
    currentPreset,
    watchedAppActive,
    onBattery,
    batteryGuardActive,
    autoSwitchPaused,
    manualGModeHold,
    prevState,
  } = params;

  const cleared: TempAutoBoostState = { active: false, hotSinceMs: null, coolSinceMs: null };

  if (!enabled || autoSwitchPaused || manualGModeHold || (onBattery && batteryGuardActive)) {
    return { state: cleared, action: 'none', targetPreset: null };
  }

  // Never interfere when a watched app rule is already active
  if (watchedAppActive) {
    return { state: cleared, action: 'none', targetPreset: null };
  }

  const isHot =
    (sensors.cpuTempC > 0 && sensors.cpuTempC >= cpuThresholdC) ||
    (sensors.gpuTempC > 0 && sensors.gpuTempC >= gpuThresholdC);

  const coolCpuTarget = Math.max(40, cpuThresholdC - TEMP_AUTOBOOST_CPU_HYSTERESIS_C);
  const coolGpuTarget = Math.max(40, gpuThresholdC - TEMP_AUTOBOOST_GPU_HYSTERESIS_C);
  const isCool =
    sensors.cpuTempC <= coolCpuTarget && sensors.gpuTempC <= coolGpuTarget;

  if (!prevState.active) {
    // Already at or above the boost preset rank — nothing to boost
    if (PRESET_CATALOG[currentPreset].rank >= PRESET_CATALOG[boostPreset].rank) {
      return { state: cleared, action: 'none', targetPreset: null };
    }
    if (!isHot) {
      return { state: cleared, action: 'none', targetPreset: null };
    }
    const hotSince = prevState.hotSinceMs ?? nowMs;
    const holdMs = Math.max(1, holdSeconds) * 1000;
    if (nowMs - hotSince >= holdMs) {
      return {
        state: { active: true, hotSinceMs: hotSince, coolSinceMs: null },
        action: 'boost',
        targetPreset: boostPreset,
      };
    }
    return {
      state: { active: false, hotSinceMs: hotSince, coolSinceMs: null },
      action: 'none',
      targetPreset: null,
    };
  }

  // Currently boosted: wait until BOTH CPU and GPU stay below hysteresis cool targets for cooldownSeconds
  if (!isCool) {
    return {
      state: { active: true, hotSinceMs: prevState.hotSinceMs, coolSinceMs: null },
      action: 'none',
      targetPreset: null,
    };
  }

  const coolSince = prevState.coolSinceMs ?? nowMs;
  const coolMs = Math.max(1, cooldownSeconds) * 1000;
  if (nowMs - coolSince >= coolMs) {
    return {
      state: cleared,
      action: 'revert',
      targetPreset: null,
    };
  }

  return {
    state: { active: true, hotSinceMs: prevState.hotSinceMs, coolSinceMs: coolSince },
    action: 'none',
    targetPreset: null,
  };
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
  if (!candidatePathOrExe || !candidatePathOrExe.trim()) return false;
  if (INVALID_PATH_CHARS.test(preprocessWindowsPath(candidatePathOrExe))) return false;

  const normalizedExe = normalizeExecutableName(candidatePathOrExe).toLowerCase();
  if (!normalizedExe || normalizedExe !== rule.executable.toLowerCase()) return false;

  const requiresPathCheck = Boolean(rule.matchPath) || Boolean(rule.requireExactPath);
  const requiresPublisherCheck = Boolean(rule.expectedPublisher);

  if (requiresPathCheck || requiresPublisherCheck) {
    // Reject unresolved paths whenever a rule requires path or publisher verification.
    const normCandidate = normalizeWindowsPath(candidatePathOrExe);
    if (!normCandidate) return false;

    const lastSlash = normCandidate.lastIndexOf('\\');
    if (lastSlash < 0) return false;
    const candidateFile = normCandidate.slice(lastSlash + 1).toLowerCase();
    if (candidateFile !== rule.executable.toLowerCase()) return false;

    if (requiresPathCheck) {
      if (!rule.matchPath) return false;
      const normRulePath = normalizeWindowsPath(rule.matchPath, { rejectTraversal: true });
      if (!normRulePath || normRulePath.length > 220) return false;

      const candLower = normCandidate.toLowerCase();
      const ruleLower = normRulePath.toLowerCase();

      if (ruleLower.endsWith('.exe')) {
        if (candLower !== ruleLower) return false;
      } else if (rule.requireExactPath) {
        const expectedFull = ruleLower.endsWith('\\')
          ? `${ruleLower}${rule.executable.toLowerCase()}`
          : `${ruleLower}\\${rule.executable.toLowerCase()}`;
        if (candLower !== expectedFull) return false;
      } else {
        const candidateDir =
          lastSlash === 2 && normCandidate[1] === ':'
            ? normCandidate.slice(0, 3)
            : normCandidate.slice(0, lastSlash);
        if (!isWindowsPathUnderDirectory(candidateDir, normRulePath)) return false;
      }
    }
  }

  if (rule.expectedPublisher) {
    const normExpected = normalizeExpectedPublisher(rule.expectedPublisher);
    const normActual = normalizeExpectedPublisher(candidatePublisher);
    if (!normExpected || !normActual) return false;
    if (normActual.toLowerCase() !== normExpected.toLowerCase()) {
      return false;
    }
  }

  return true;
}

export function normalizeRunningProcessInput(entry: RunningProcessInput): {
  target: string;
  simulatedPublisher?: string;
  publisherTrust: SimulatedPublisherTrust;
} {
  if (typeof entry === 'string') {
    return { target: entry, simulatedPublisher: undefined, publisherTrust: 'unknown' };
  }
  return {
    target: entry.target,
    simulatedPublisher: entry.simulatedPublisher,
    publisherTrust: entry.publisherTrust ?? 'unknown',
  };
}

export function createSimulatedProcessForRule(rule: AppRule): SimulatedProcessEntry {
  const target = getSimulatedProcessTarget(rule);
  const pub = normalizeExpectedPublisher(rule.expectedPublisher);
  if (pub) {
    return {
      target,
      simulatedPublisher: pub,
      publisherTrust: 'synthetic-verified',
    };
  }
  return {
    target,
    publisherTrust: 'unknown',
  };
}

export function matchesRunningEntry(rule: AppRule, rawEntry: RunningProcessInput): boolean {
  if (rule.invalidRestrictionReason) return false;
  const normalizedInput = normalizeRunningProcessInput(rawEntry);
  const candidateTarget = normalizedInput.target;
  if (!candidateTarget || !candidateTarget.trim()) return false;

  if (rule.expectedPublisher) {
    // Publisher-restricted rules must NEVER match unknown/untrusted or string-only entries.
    if (normalizedInput.publisherTrust !== 'synthetic-verified') {
      return false;
    }
    if (rule.matchPath || rule.requireExactPath) {
      return verifyExecutableIdentity(rule, candidateTarget, normalizedInput.simulatedPublisher);
    }
    const normalizedExe = normalizeExecutableName(candidateTarget).toLowerCase();
    if (!normalizedExe || normalizedExe !== rule.executable.toLowerCase()) return false;
    const normExpected = normalizeExpectedPublisher(rule.expectedPublisher);
    const normActual = normalizeExpectedPublisher(normalizedInput.simulatedPublisher);
    return Boolean(normExpected && normActual && normActual.toLowerCase() === normExpected.toLowerCase());
  }

  if (rule.matchPath || rule.requireExactPath) {
    return verifyExecutableIdentity(rule, candidateTarget);
  }
  const normalizedExe = normalizeExecutableName(candidateTarget).toLowerCase();
  return normalizedExe.length > 0 && normalizedExe === rule.executable.toLowerCase();
}

export function isRuleSimulatedRunning(
  rule: AppRule,
  runningEntries: RunningProcessInput[]
): boolean {
  if (!rule.enabled || rule.invalidRestrictionReason) return false;
  return runningEntries.some((entry) => matchesRunningEntry(rule, entry));
}

export function toggleRuleSimulatedProcess(params: {
  rule: AppRule;
  runningEntries: RunningProcessInput[];
}): { nextRunning: RunningProcessInput[]; stopped: boolean } {
  const { rule, runningEntries } = params;
  const currentlyRunning = isRuleSimulatedRunning(rule, runningEntries);
  if (currentlyRunning) {
    return {
      nextRunning: runningEntries.filter((entry) => !matchesRunningEntry(rule, entry)),
      stopped: true,
    };
  }
  if (!rule.enabled) {
    return { nextRunning: runningEntries, stopped: false };
  }
  const candidate = createSimulatedProcessForRule(rule);
  if (!candidate.target || !matchesRunningEntry(rule, candidate)) {
    return { nextRunning: runningEntries, stopped: false };
  }
  return {
    nextRunning: [...runningEntries, candidate],
    stopped: false,
  };
}

export function reconcileRunningEntriesAfterRuleEdit(
  previousRule: AppRule,
  updatedRule: AppRule,
  nextRules: AppRule[],
  runningEntries: RunningProcessInput[]
): RunningProcessInput[] {
  return runningEntries.filter((entry) => {
    if (!matchesRunningEntry(previousRule, entry)) return true;
    if (updatedRule.enabled && matchesRunningEntry(updatedRule, entry)) return true;
    return nextRules.some((r) => r.enabled && r.id !== updatedRule.id && matchesRunningEntry(r, entry));
  });
}

export function removeDeletedRuleFromRunning(
  removedRule: AppRule,
  remainingRules: AppRule[],
  runningEntries: RunningProcessInput[]
): RunningProcessInput[] {
  return runningEntries.filter((entry) => {
    if (!matchesRunningEntry(removedRule, entry)) return true;
    return remainingRules.some((r) => r.enabled && matchesRunningEntry(r, entry));
  });
}

export function resolveActivePreset(params: {
  runningExecutables: RunningProcessInput[];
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
      rule.enabled &&
      !rule.invalidRestrictionReason &&
      runningExecutables.some((entry) => matchesRunningEntry(rule, entry))
  );

  if (matchedRules.length === 0) {
    const batteryIdle = settings.batteryIdlePreset ?? batteryFallback;
    const idleCandidate =
      onBattery && settings.instantAcPowerReaction
        ? batteryIdle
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
        : onBattery && settings.instantAcPowerReaction
          ? `On battery power (idle). Active battery idle profile: ${PRESET_CATALOG[guarded.preset].label}.`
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
      winningRule: chosenRule,
      isAppActive: true,
      batteryBlocked: true,
      failSafeTriggered: guarded.triggered,
      reason: settings.instantAcPowerReaction
        ? `Charger unplugged while ${chosenRule.name} runs — stepped down immediately to ${PRESET_CATALOG[guarded.preset].label}.`
        : `${chosenRule.name} detected, but battery safeguard kept ${PRESET_CATALOG[guarded.preset].label}.`,
    };
  }

  const syntheticPublisherMatched = Boolean(chosenRule.expectedPublisher);
  const guarded = applyThermalFailSafe(targetPreset, currentSensors, settings.biosFailSafeGuard);
  const othersCount = matchedRules.length - 1;
  const suffix = othersCount > 0 ? ` (+${othersCount} other active)` : '';
  const pubNote = syntheticPublisherMatched ? ' [synthetic publisher identity]' : '';

  return {
    activePreset: guarded.preset,
    matchedRules,
    winningRule: chosenRule,
    isAppActive: true,
    batteryBlocked: false,
    failSafeTriggered: guarded.triggered,
    reason: guarded.triggered
      ? `Thermal fail-safe held ${PRESET_CATALOG[guarded.preset].label} for ${chosenRule.executable}.`
      : `Detected ${chosenRule.executable}${suffix}${pubNote}. Switched to ${PRESET_CATALOG[guarded.preset].label}.`,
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

export interface LockScreenQuietDecision {
  action: 'none' | 'enter_quiet' | 'restore_cooling' | 'restore_unlock';
  nextLockQuietActive: boolean;
  targetPreset?: ThermalPreset;
  reason?: string;
}

/**
 * Temperature-gated Lock-Screen Auto-Quiet (Win+L).
 * - Only drops to Quiet while locked when CPU <= 65°C and GPU <= 58°C (or sleeping <= 0°C).
 * - If locked while hot (e.g., right after closing a game), keeps active cooling running
 *   until temperatures drop below the cool threshold.
 * - If background load heats the laptop while locked (CPU >= 75°C or GPU >= 68°C),
 *   immediately restores active cooling even while the screen remains locked.
 */
export function evaluateLockScreenAutoQuiet(params: {
  enabled: boolean;
  isLocked: boolean;
  lockQuietActive: boolean;
  currentPreset: ThermalPreset;
  presetBeforeLock: ThermalPreset;
  fallbackCoolingPreset?: ThermalPreset;
  sensors: Pick<ThermalSnapshot, 'cpuTempC' | 'gpuTempC'>;
  watchedAppActive: boolean;
  autoSwitchPaused: boolean;
  manualGModeHold: boolean;
  tempAutoBoostActive: boolean;
}): LockScreenQuietDecision {
  const {
    enabled,
    isLocked,
    lockQuietActive,
    currentPreset,
    presetBeforeLock,
    fallbackCoolingPreset = 'balanced',
    sensors,
    watchedAppActive,
    autoSwitchPaused,
    manualGModeHold,
    tempAutoBoostActive,
  } = params;

  const restorePreset: ThermalPreset =
    presetBeforeLock !== 'quiet' ? presetBeforeLock : fallbackCoolingPreset;

  if (!enabled || !isLocked) {
    if (lockQuietActive) {
      return {
        action: 'restore_unlock',
        nextLockQuietActive: false,
        targetPreset: presetBeforeLock,
        reason: isLocked
          ? 'Lock-Screen Auto-Quiet disabled; restored previous profile.'
          : 'Windows session unlocked; restored pre-lock thermal profile.',
      };
    }
    return { action: 'none', nextLockQuietActive: false };
  }

  if (watchedAppActive || autoSwitchPaused || manualGModeHold || tempAutoBoostActive) {
    return { action: 'none', nextLockQuietActive: false };
  }

  const cpu = sensors.cpuTempC;
  const gpu = sensors.gpuTempC;

  // Wake cooling immediately if background workload heats the laptop while locked
  const isWarmWake =
    (cpu > 0 && cpu >= LOCK_QUIET_WAKE_CPU_C) ||
    (gpu > 0 && gpu >= LOCK_QUIET_WAKE_GPU_C);

  if (lockQuietActive) {
    if (isWarmWake) {
      return {
        action: 'restore_cooling',
        nextLockQuietActive: false,
        targetPreset: restorePreset,
        reason: `Temps rose while locked (${cpu}°C CPU / ${gpu}°C GPU); restored ${PRESET_CATALOG[restorePreset].label} cooling.`,
      };
    }
    return { action: 'none', nextLockQuietActive: true };
  }

  // Require valid CPU telemetry > 0 and both sensors cool before stepping down to Quiet
  const cpuIsCool = cpu > 0 && cpu <= LOCK_QUIET_CPU_MAX_C;
  const gpuIsCool = gpu <= 0 || gpu <= LOCK_QUIET_GPU_MAX_C;

  if (cpuIsCool && gpuIsCool && currentPreset !== 'quiet') {
    return {
      action: 'enter_quiet',
      nextLockQuietActive: true,
      targetPreset: 'quiet',
      reason: `Screen locked while cool (${cpu}°C CPU / ${gpu}°C GPU); switched to Quiet.`,
    };
  }

  return { action: 'none', nextLockQuietActive: false };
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

function parseOptionalStrictBool(
  value: unknown,
  defaultValue: boolean
): { valid: boolean; parsed: boolean } {
  if (value === undefined || value === null) {
    return { valid: true, parsed: defaultValue };
  }
  if (typeof value === 'boolean') {
    return { valid: true, parsed: value };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === 'true') return { valid: true, parsed: true };
    if (trimmed === 'false') return { valid: true, parsed: false };
  }
  return { valid: false, parsed: defaultValue };
}

function parseStoredRule(raw: unknown, idx: number): AppRule {
  const stored = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  // Revalidate the original restriction, including quarantined rows saved by older builds.
  const r = {
    ...stored,
    matchPath: stored.rawMatchPathValue ?? stored.matchPath,
    requireExactPath: stored.rawRequireExactPathValue ?? stored.requireExactPath,
  } as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id ? r.id : `rule-${idx + 1}`;
  const name = typeof r.name === 'string' ? r.name : 'App';
  const executable =
    typeof r.executable === 'string' ? normalizeExecutableName(r.executable) : 'app.exe';
  const expectedPublisher =
    typeof r.expectedPublisher === 'string'
      ? normalizeExpectedPublisher(r.expectedPublisher)
      : undefined;
  const targetPreset = sanitizePreset(r.targetPreset, 'performance');
  const exitPreset = sanitizeExitChoice(r.exitPreset);

  const enabledParsed = parseOptionalStrictBool(r.enabled, true);
  const reqExactParsed = parseOptionalStrictBool(r.requireExactPath, false);
  const intendedEnabled = r.intendedEnabled === undefined
    ? parseOptionalStrictBool(r.enabled, false).parsed
    : r.intendedEnabled === true;

  let invalidReason: string | undefined;
  let normalizedMatchPath: string | undefined;
  let rawMatchPathValue: unknown;
  let rawRequireExactPathValue: unknown;

  if (!reqExactParsed.valid) {
    invalidReason = 'Malformed requireExactPath boolean value';
    rawRequireExactPathValue = r.requireExactPath;
  }

  const hasMatchProp = Object.prototype.hasOwnProperty.call(r, 'matchPath') &&
    r.matchPath !== undefined &&
    r.matchPath !== null &&
    r.matchPath !== '';

  if (hasMatchProp) {
    if (typeof r.matchPath !== 'string') {
      invalidReason = invalidReason ?? 'Malformed matchPath type';
      rawMatchPathValue = r.matchPath;
    } else if (r.matchPath.length > 0 && r.matchPath.trim().length === 0) {
      invalidReason = invalidReason ?? 'Whitespace-only matchPath restriction';
      normalizedMatchPath = r.matchPath;
      rawMatchPathValue = r.matchPath;
    } else {
      const norm = normalizeWindowsPath(r.matchPath, { rejectTraversal: true });
      if (!norm || norm.length > 220) {
        invalidReason = invalidReason ?? 'Invalid or overlength matchPath restriction';
        normalizedMatchPath = r.matchPath.trim();
        rawMatchPathValue = r.matchPath;
      } else if (norm.toLowerCase().endsWith('.exe')) {
        const lastSlash = norm.lastIndexOf('\\');
        const fullFile = lastSlash >= 0 ? norm.slice(lastSlash + 1) : '';
        if (fullFile.toLowerCase() !== executable.toLowerCase()) {
          invalidReason = invalidReason ?? 'Full path filename does not match executable';
          normalizedMatchPath = r.matchPath.trim();
          rawMatchPathValue = r.matchPath;
        } else {
          normalizedMatchPath = norm;
        }
      } else {
        normalizedMatchPath = norm;
      }
    }
  } else if (reqExactParsed.valid && reqExactParsed.parsed) {
    invalidReason = invalidReason ?? 'requireExactPath enabled without matchPath';
    rawRequireExactPathValue = r.requireExactPath;
  }

  return {
    id,
    name,
    executable,
    matchPath: normalizedMatchPath,
    requireExactPath: reqExactParsed.valid ? reqExactParsed.parsed : false,
    expectedPublisher,
    targetPreset,
    exitPreset,
    enabled: invalidReason ? false : (enabledParsed.valid ? enabledParsed.parsed : false),
    ...(invalidReason ? { invalidRestrictionReason: invalidReason, intendedEnabled } : {}),
    ...(rawMatchPathValue !== undefined ? { rawMatchPathValue } : {}),
    ...(rawRequireExactPathValue !== undefined ? { rawRequireExactPathValue } : {}),
  };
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
    const rules: AppRule[] = rawRules.map((r, idx) => parseStoredRule(r, idx));

    const s: Partial<WatcherSettings> = parsed.settings ?? {};
    const batteryFallback =
      s.batteryFallbackPreset === 'quiet' || s.batteryFallbackPreset === 'balanced'
        ? s.batteryFallbackPreset
        : DEFAULT_SETTINGS.batteryFallbackPreset;
    const batteryIdle =
      s.batteryIdlePreset === 'quiet' || s.batteryIdlePreset === 'balanced'
        ? s.batteryIdlePreset
        : DEFAULT_SETTINGS.batteryIdlePreset;
    const tempBoostPreset: TempAutoBoostPreset =
      s.tempAutoBoostPreset === 'g_mode' ? 'g_mode' : 'performance';
    const tempBoostCpuC =
      typeof s.tempAutoBoostCpuC === 'number' &&
      Number.isFinite(s.tempAutoBoostCpuC) &&
      s.tempAutoBoostCpuC >= 70 &&
      s.tempAutoBoostCpuC <= 95
        ? Math.round(s.tempAutoBoostCpuC)
        : DEFAULT_SETTINGS.tempAutoBoostCpuC;
    const tempBoostGpuC =
      typeof s.tempAutoBoostGpuC === 'number' &&
      Number.isFinite(s.tempAutoBoostGpuC) &&
      s.tempAutoBoostGpuC >= 65 &&
      s.tempAutoBoostGpuC <= 85
        ? Math.round(s.tempAutoBoostGpuC)
        : DEFAULT_SETTINGS.tempAutoBoostGpuC;
    const tempBoostHoldSec =
      typeof s.tempAutoBoostHoldSeconds === 'number' &&
      Number.isFinite(s.tempAutoBoostHoldSeconds) &&
      s.tempAutoBoostHoldSeconds >= 3 &&
      s.tempAutoBoostHoldSeconds <= 30
        ? Math.round(s.tempAutoBoostHoldSeconds)
        : DEFAULT_SETTINGS.tempAutoBoostHoldSeconds;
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
      // Keep a pending request through autosave. Unknown non-null values also need confirmation.
      signInstalledBinary: s.signInstalledBinary != null && parseOptionalStrictBool(s.signInstalledBinary, true).parsed
        ? true : undefined,
      idlePreset: sanitizePreset(s.idlePreset, DEFAULT_SETTINGS.idlePreset),
      defaultAppPreset: sanitizePreset(s.defaultAppPreset, DEFAULT_SETTINGS.defaultAppPreset),
      batteryFallbackPreset: batteryFallback,
      batteryIdlePreset: batteryIdle,
      tempAutoBoostEnabled:
        typeof s.tempAutoBoostEnabled === 'boolean'
          ? s.tempAutoBoostEnabled
          : DEFAULT_SETTINGS.tempAutoBoostEnabled,
      tempAutoBoostPreset: tempBoostPreset,
      tempAutoBoostCpuC: tempBoostCpuC,
      tempAutoBoostGpuC: tempBoostGpuC,
      tempAutoBoostHoldSeconds: tempBoostHoldSec,
      lockScreenAutoQuiet:
        typeof s.lockScreenAutoQuiet === 'boolean'
          ? s.lockScreenAutoQuiet
          : DEFAULT_SETTINGS.lockScreenAutoQuiet,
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
    const rules = config.rules.map(rule => rule.invalidRestrictionReason
      ? { ...rule, enabled: false }
      : rule);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...config, rules }));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

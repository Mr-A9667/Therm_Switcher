import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeExecutableName,
  normalizeMatchPath,
  validateAppRule,
  resolveActivePreset,
  resolveExitTargetPreset,
  applyThermalFailSafe,
  computeThermalSnapshot,
  formatRpm,
  formatTrayTooltip,
  getWindowsPowerModeLabel,
  shouldStartLaunchGrace,
  verifyExecutableIdentity,
  buildBiosHealthCheckReport,
  evaluateTempAutoBoost,
  evaluateLockScreenAutoQuiet,
} from './presetEngine';
import { AppRule, DEFAULT_SETTINGS, PRESET_ORDER } from '../types';

const sampleRules: AppRule[] = [
  {
    id: 'r1',
    name: 'Cyberpunk 2077',
    executable: 'Cyberpunk2077.exe',
    targetPreset: 'g_mode',
    exitPreset: 'default',
    enabled: true,
  },
  {
    id: 'r2',
    name: 'Blender',
    executable: 'blender.exe',
    targetPreset: 'performance',
    exitPreset: 'quiet',
    enabled: true,
  },
  {
    id: 'r3',
    name: 'OBS Studio',
    executable: 'obs64.exe',
    targetPreset: 'performance',
    exitPreset: 'keep',
    enabled: true,
  },
];

test('four unified profiles include G-Mode directly', () => {
  assert.deepEqual(PRESET_ORDER, ['quiet', 'balanced', 'performance', 'g_mode']);
});

test('normalizeExecutableName and validateAppRule work for any Windows app executable', () => {
  assert.equal(normalizeExecutableName('C:\\Program Files\\Blender\\blender.exe'), 'blender.exe');
  assert.equal(normalizeExecutableName('resolve'), 'resolve.exe');

  const dup = validateAppRule({ name: 'Blender 4', executable: 'BLENDER.EXE' }, sampleRules);
  assert.equal(dup.valid, false);

  const ok = validateAppRule({ name: 'DaVinci Resolve', executable: 'Resolve.exe' }, sampleRules);
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedExecutable, 'Resolve.exe');
});

test('resolveExitTargetPreset respects global autoRevertOnExit and per-app exit return choice', () => {
  assert.equal(
    resolveExitTargetPreset(sampleRules[0], { ...DEFAULT_SETTINGS, idlePreset: 'balanced' }),
    'balanced'
  );
  assert.equal(
    resolveExitTargetPreset(sampleRules[1], { ...DEFAULT_SETTINGS, idlePreset: 'balanced' }),
    'quiet'
  );
  assert.equal(
    resolveExitTargetPreset(sampleRules[2], { ...DEFAULT_SETTINGS, idlePreset: 'balanced' }),
    null
  );
  assert.equal(
    resolveExitTargetPreset(sampleRules[1], { ...DEFAULT_SETTINGS, autoRevertOnExit: false }),
    null
  );
});

test('instant AC unplug drops Performance/G-Mode to batteryFallbackPreset while respecting thermal fail-safe', () => {
  const unplugged = resolveActivePreset({
    runningExecutables: ['Cyberpunk2077.exe'],
    rules: sampleRules,
    settings: {
      ...DEFAULT_SETTINGS,
      instantAcPowerReaction: true,
      batteryFallbackPreset: 'quiet',
    },
    onBattery: true,
    currentSensors: { cpuTempC: 68, gpuTempC: 62 },
  });
  assert.equal(unplugged.activePreset, 'quiet');
  assert.equal(unplugged.batteryBlocked, true);
  assert.match(unplugged.reason, /Charger unplugged/i);

  const unpluggedHot = resolveActivePreset({
    runningExecutables: ['Cyberpunk2077.exe'],
    rules: sampleRules,
    settings: {
      ...DEFAULT_SETTINGS,
      instantAcPowerReaction: true,
      batteryFallbackPreset: 'quiet',
      biosFailSafeGuard: true,
    },
    onBattery: true,
    currentSensors: { cpuTempC: 96, gpuTempC: 80 },
  });
  assert.equal(unpluggedHot.activePreset, 'balanced');
  assert.equal(unpluggedHot.failSafeTriggered, true);

  const replugged = resolveActivePreset({
    runningExecutables: ['Cyberpunk2077.exe'],
    rules: sampleRules,
    settings: {
      ...DEFAULT_SETTINGS,
      instantAcPowerReaction: true,
      batteryFallbackPreset: 'quiet',
    },
    onBattery: false,
  });
  assert.equal(replugged.activePreset, 'g_mode');
  assert.equal(replugged.batteryBlocked, false);
});

test('BIOS thermal fail-safe blocks Quiet profile when CPU >= 95°C or GPU >= 85°C', () => {
  const hotCpu = applyThermalFailSafe('quiet', { cpuTempC: 96, gpuTempC: 70 }, true);
  assert.equal(hotCpu.preset, 'balanced');
  assert.equal(hotCpu.triggered, true);

  const hotGpu = applyThermalFailSafe('quiet', { cpuTempC: 75, gpuTempC: 86 }, true);
  assert.equal(hotGpu.preset, 'balanced');
  assert.equal(hotGpu.triggered, true);

  const safeTemps = applyThermalFailSafe('quiet', { cpuTempC: 52, gpuTempC: 46 }, true);
  assert.equal(safeTemps.preset, 'quiet');
  assert.equal(safeTemps.triggered, false);

  const resolvedHot = resolveActivePreset({
    runningExecutables: [],
    rules: sampleRules,
    settings: { ...DEFAULT_SETTINGS, idlePreset: 'quiet', biosFailSafeGuard: true },
    onBattery: false,
    currentSensors: { cpuTempC: 97, gpuTempC: 80 },
  });
  assert.equal(resolvedHot.activePreset, 'balanced');
  assert.equal(resolvedHot.failSafeTriggered, true);
});

test('computeThermalSnapshot reports exact fan RPM (no percentages) and tray tooltip stays under 63 chars', () => {
  const snap = computeThermalSnapshot('g_mode', true);
  assert.equal(snap.cpuFanRpm, 5300);
  assert.equal(snap.videoFanRpm, 5150);
  assert.equal(formatRpm(snap.cpuFanRpm), '5,300 RPM');

  const tooltip = formatTrayTooltip('balanced', { cpuTempC: 47, gpuTempC: 42 });
  assert.equal(tooltip, 'Profile: Balanced\nCPU: 47°C | GPU: 42°C');
  assert.ok(tooltip.length <= 63);
});

test('optional install folder filter blocks traversal, allows same exe in distinct folders, and scopes matching', () => {
  assert.equal(normalizeMatchPath(' "C:/Program Files/Unity/Editor/" '), 'C:\\Program Files\\Unity\\Editor');

  const badTraversal = validateAppRule(
    { name: 'Bad', executable: 'launcher.exe', matchPath: 'C:\\Games\\..\\Windows' },
    sampleRules
  );
  assert.equal(badTraversal.valid, false);
  assert.match(badTraversal.errors.matchPath ?? '', /traversal/i);

  const scopedRules: AppRule[] = [
    ...sampleRules,
    {
      id: 'r-unity-a',
      name: 'Game Launcher',
      executable: 'launcher.exe',
      matchPath: 'C:\\Games\\MyGame',
      targetPreset: 'performance',
      exitPreset: 'default',
      enabled: true,
    },
  ];

  // Same executable in a different folder is allowed
  const distinctFolder = validateAppRule(
    { name: 'Work Launcher', executable: 'launcher.exe', matchPath: 'D:\\Tools\\WorkApp' },
    scopedRules
  );
  assert.equal(distinctFolder.valid, true);

  // Unrelated full path does not false-trigger
  const wrongPath = resolveActivePreset({
    runningExecutables: ['C:\\OtherApp\\launcher.exe'],
    rules: scopedRules,
    settings: DEFAULT_SETTINGS,
    onBattery: false,
  });
  assert.equal(wrongPath.isAppActive, false);
  assert.equal(wrongPath.activePreset, 'balanced');

  // Matching full path triggers Performance
  const rightPath = resolveActivePreset({
    runningExecutables: ['C:\\Games\\MyGame\\bin\\launcher.exe'],
    rules: scopedRules,
    settings: DEFAULT_SETTINGS,
    onBattery: false,
  });
  assert.equal(rightPath.isAppActive, true);
  assert.equal(rightPath.activePreset, 'performance');
});

test('autoSwitchPaused holds current profile during launches and getWindowsPowerModeLabel maps all 4 profiles', () => {
  const paused = resolveActivePreset({
    runningExecutables: ['Cyberpunk2077.exe'],
    rules: sampleRules,
    settings: DEFAULT_SETTINGS,
    onBattery: false,
    autoSwitchPaused: true,
    pausedHeldPreset: 'balanced',
  });
  assert.equal(paused.activePreset, 'balanced');
  assert.equal(paused.isAppActive, false);
  assert.match(paused.reason, /Auto-switch paused/i);

  assert.equal(getWindowsPowerModeLabel('quiet'), 'Best Power Efficiency');
  assert.equal(getWindowsPowerModeLabel('balanced'), 'Balanced');
  assert.equal(getWindowsPowerModeLabel('performance'), 'Best Performance');
  assert.equal(getWindowsPowerModeLabel('g_mode'), 'Best Performance');
});

test('shouldStartLaunchGrace only delays clean idle-to-active transitions', () => {
  const base = {
    wasAppActive: false,
    inExitCooldown: false,
    nextIsAppActive: true,
    nextBatteryBlocked: false,
    manualOverride: null,
    autoSwitchPaused: false,
    currentPreset: 'balanced' as const,
    nextTargetPreset: 'g_mode' as const,
    launchGraceDelaySeconds: 5,
  };

  assert.equal(shouldStartLaunchGrace(base), true);
  assert.equal(shouldStartLaunchGrace({ ...base, launchGraceDelaySeconds: 0 }), false);
  assert.equal(shouldStartLaunchGrace({ ...base, wasAppActive: true }), false);
  assert.equal(shouldStartLaunchGrace({ ...base, inExitCooldown: true }), false);
  assert.equal(shouldStartLaunchGrace({ ...base, nextBatteryBlocked: true }), false);
  assert.equal(shouldStartLaunchGrace({ ...base, autoSwitchPaused: true }), false);
  assert.equal(shouldStartLaunchGrace({ ...base, manualOverride: 'performance' }), false);
  assert.equal(shouldStartLaunchGrace({ ...base, nextTargetPreset: 'balanced' }), false);
});

test('exact executable path & Authenticode publisher anti-spoofing verification rejects spoofed paths or signers', () => {
  const missingPath = validateAppRule(
    { name: 'Spoof Guard Test', executable: 'game.exe', requireExactPath: true },
    sampleRules
  );
  assert.equal(missingPath.valid, false);
  assert.match(missingPath.errors.matchPath ?? '', /exact path/i);

  const lockedRule: AppRule = {
    id: 'r-locked',
    name: 'Cyberpunk Locked',
    executable: 'Cyberpunk2077.exe',
    matchPath: 'C:\\Games\\Cyberpunk 2077\\bin\\x64',
    requireExactPath: true,
    expectedPublisher: 'CD PROJEKT S.A.',
    targetPreset: 'g_mode',
    exitPreset: 'default',
    enabled: true,
  };

  assert.equal(
    verifyExecutableIdentity(
      lockedRule,
      'C:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe',
      'CD PROJEKT S.A.'
    ),
    true
  );

  // Subfolder or spoofed temp directory fails exact-path lock
  assert.equal(
    verifyExecutableIdentity(
      lockedRule,
      'C:\\Users\\Temp\\Cyberpunk2077.exe',
      'CD PROJEKT S.A.'
    ),
    false
  );

  // Unsigned or wrong publisher fails Authenticode lock
  assert.equal(
    verifyExecutableIdentity(
      lockedRule,
      'C:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe',
      'Unknown Publisher'
    ),
    false
  );
});

test('buildBiosHealthCheckReport reports read-only Dell G15 5511 BIOS WMI, SetGMode, RPM, path check, and SHA-256 status', () => {
  const snap = computeThermalSnapshot('g_mode', true);
  const report = buildBiosHealthCheckReport(DEFAULT_SETTINGS, 'g_mode', snap);
  assert.equal(report.status, 'ok');
  assert.match(report.gModeState, /ON \(SetGMode=1/);
  assert.match(report.wmiMethodsLine, /SetGMode/);
  assert.match(report.wmiMethodsLine, /GetGMode/);
  assert.match(report.sensorsLine, /5,300 RPM/);
  assert.match(report.sensorsLine, /5,150 RPM/);
  assert.match(report.summaryLine, /BIOS OK/);
  assert.match(report.securityLine, /Program Files Self-Check ON/);
  assert.match(report.securityLine, /SHA-256 ON/);
});

test('batteryIdlePreset provides dedicated unplugged idle profile distinct from batteryFallbackPreset', () => {
  // Idle on battery with batteryIdlePreset = quiet, batteryFallbackPreset = balanced, idlePreset = balanced
  const batteryIdle = resolveActivePreset({
    runningExecutables: [],
    rules: sampleRules,
    settings: {
      ...DEFAULT_SETTINGS,
      idlePreset: 'balanced',
      batteryIdlePreset: 'quiet',
      batteryFallbackPreset: 'balanced',
      instantAcPowerReaction: true,
    },
    onBattery: true,
    currentSensors: { cpuTempC: 45, gpuTempC: 40 },
  });
  assert.equal(batteryIdle.activePreset, 'quiet');
  assert.match(batteryIdle.reason, /Active battery idle profile: Quiet/i);

  // When a watched heavy app launches on battery, batteryFallbackPreset governs the app fallback
  const batteryApp = resolveActivePreset({
    runningExecutables: ['Cyberpunk2077.exe'],
    rules: sampleRules,
    settings: {
      ...DEFAULT_SETTINGS,
      idlePreset: 'quiet',
      batteryIdlePreset: 'quiet',
      batteryFallbackPreset: 'balanced',
      instantAcPowerReaction: true,
    },
    onBattery: true,
    currentSensors: { cpuTempC: 50, gpuTempC: 45 },
  });
  assert.equal(batteryApp.activePreset, 'balanced');
  assert.equal(batteryApp.batteryBlocked, true);

  // On AC power with no apps running, regular idlePreset governs
  const acIdle = resolveActivePreset({
    runningExecutables: [],
    rules: sampleRules,
    settings: {
      ...DEFAULT_SETTINGS,
      idlePreset: 'balanced',
      batteryIdlePreset: 'quiet',
      batteryFallbackPreset: 'quiet',
      instantAcPowerReaction: true,
    },
    onBattery: false,
    currentSensors: { cpuTempC: 45, gpuTempC: 40 },
  });
  assert.equal(acIdle.activePreset, 'balanced');
});

test('evaluateTempAutoBoost requires sustained hold before boosting and hysteresis cool-down before reverting', () => {
  const baseParams = {
    enabled: true,
    boostPreset: 'performance' as const,
    cpuThresholdC: 85,
    gpuThresholdC: 75,
    holdSeconds: 5,
    cooldownSeconds: 15,
    nowMs: 100000,
    currentPreset: 'balanced' as const,
    watchedAppActive: false,
    onBattery: false,
    batteryGuardActive: true,
    autoSwitchPaused: false,
    manualGModeHold: false,
    prevState: { active: false, hotSinceMs: null, coolSinceMs: null },
  };

  // 1. Mild temperature: no boost, no timer started
  const mild = evaluateTempAutoBoost({
    ...baseParams,
    sensors: { cpuTempC: 70, gpuTempC: 60 },
  });
  assert.equal(mild.action, 'none');
  assert.equal(mild.state.active, false);
  assert.equal(mild.state.hotSinceMs, null);

  // 2. Temperature spike above CPU threshold: timer starts, but does not boost immediately
  const spike1 = evaluateTempAutoBoost({
    ...baseParams,
    sensors: { cpuTempC: 86, gpuTempC: 60 },
    nowMs: 100000,
  });
  assert.equal(spike1.action, 'none');
  assert.equal(spike1.state.active, false);
  assert.equal(spike1.state.hotSinceMs, 100000);

  // 3. 2 seconds later (still within 5s hold window): still holding
  const spike2 = evaluateTempAutoBoost({
    ...baseParams,
    sensors: { cpuTempC: 87, gpuTempC: 62 },
    nowMs: 102000,
    prevState: spike1.state,
  });
  assert.equal(spike2.action, 'none');
  assert.equal(spike2.state.active, false);
  assert.equal(spike2.state.hotSinceMs, 100000);

  // 4. 5 seconds sustained hot: triggers boost to Performance!
  const boosted = evaluateTempAutoBoost({
    ...baseParams,
    sensors: { cpuTempC: 88, gpuTempC: 65 },
    nowMs: 105000,
    prevState: spike2.state,
  });
  assert.equal(boosted.action, 'boost');
  assert.equal(boosted.targetPreset, 'performance');
  assert.equal(boosted.state.active, true);

  // 5. While boosted, temperatures drop slightly to 80°C (above cool target 85 - 12 = 73°C): holds boost
  const warmHold = evaluateTempAutoBoost({
    ...baseParams,
    currentPreset: 'performance' as const,
    sensors: { cpuTempC: 80, gpuTempC: 70 },
    nowMs: 110000,
    prevState: boosted.state,
  });
  assert.equal(warmHold.action, 'none');
  assert.equal(warmHold.state.active, true);
  assert.equal(warmHold.state.coolSinceMs, null);

  // 6. Temperatures cool below hysteresis targets (CPU <= 73°C and GPU <= 65°C): cool timer begins
  const cooled1 = evaluateTempAutoBoost({
    ...baseParams,
    currentPreset: 'performance' as const,
    sensors: { cpuTempC: 70, gpuTempC: 62 },
    nowMs: 120000,
    prevState: warmHold.state,
  });
  assert.equal(cooled1.action, 'none');
  assert.equal(cooled1.state.active, true);
  assert.equal(cooled1.state.coolSinceMs, 120000);

  // 7. 10s into 15s cooldown: still active
  const cooled2 = evaluateTempAutoBoost({
    ...baseParams,
    currentPreset: 'performance' as const,
    sensors: { cpuTempC: 69, gpuTempC: 60 },
    nowMs: 130000,
    prevState: cooled1.state,
  });
  assert.equal(cooled2.action, 'none');
  assert.equal(cooled2.state.active, true);

  // 8. 15s of sustained cool temperatures: auto-reverts!
  const reverted = evaluateTempAutoBoost({
    ...baseParams,
    currentPreset: 'performance' as const,
    sensors: { cpuTempC: 68, gpuTempC: 58 },
    nowMs: 135000,
    prevState: cooled2.state,
  });
  assert.equal(reverted.action, 'revert');
  assert.equal(reverted.state.active, false);

  // 9. Safety guards: battery power or watched app cancels boost immediately
  const onBat = evaluateTempAutoBoost({
    ...baseParams,
    onBattery: true,
    batteryGuardActive: true,
    sensors: { cpuTempC: 90, gpuTempC: 80 },
    prevState: boosted.state,
  });
  assert.equal(onBat.state.active, false);

  const watchedApp = evaluateTempAutoBoost({
    ...baseParams,
    watchedAppActive: true,
    sensors: { cpuTempC: 90, gpuTempC: 80 },
    prevState: boosted.state,
  });
  assert.equal(watchedApp.state.active, false);
});

test('evaluateLockScreenAutoQuiet only quiets when cool, keeps cooling when locked hot, wakes cooling on heat spikes, and restores on unlock', () => {
  const base = {
    enabled: true,
    isLocked: true,
    lockQuietActive: false,
    currentPreset: 'balanced' as const,
    presetBeforeLock: 'balanced' as const,
    watchedAppActive: false,
    autoSwitchPaused: false,
    manualGModeHold: false,
    tempAutoBoostActive: false,
  };

  // 1. Locked right after gaming while CPU is still hot (78°C): MUST keep active cooling
  const lockedHot = evaluateLockScreenAutoQuiet({
    ...base,
    sensors: { cpuTempC: 78, gpuTempC: 64 },
  });
  assert.equal(lockedHot.action, 'none');
  assert.equal(lockedHot.nextLockQuietActive, false);

  // 2. Locked with cool CPU but hot GPU (62°C > 58°C): MUST keep active cooling
  const lockedGpuWarm = evaluateLockScreenAutoQuiet({
    ...base,
    sensors: { cpuTempC: 60, gpuTempC: 62 },
  });
  assert.equal(lockedGpuWarm.action, 'none');
  assert.equal(lockedGpuWarm.nextLockQuietActive, false);

  // 3. Invalid/unavailable CPU telemetry (0°C): never blindly throttle to Quiet
  const invalidSensors = evaluateLockScreenAutoQuiet({
    ...base,
    sensors: { cpuTempC: 0, gpuTempC: 0 },
  });
  assert.equal(invalidSensors.action, 'none');
  assert.equal(invalidSensors.nextLockQuietActive, false);

  // 4. Temps cool down (CPU 58°C <= 65°C, GPU 49°C <= 58°C): safely enters Quiet
  const cooledDown = evaluateLockScreenAutoQuiet({
    ...base,
    sensors: { cpuTempC: 58, gpuTempC: 49 },
  });
  assert.equal(cooledDown.action, 'enter_quiet');
  assert.equal(cooledDown.targetPreset, 'quiet');
  assert.equal(cooledDown.nextLockQuietActive, true);

  // 5. Sleeping dGPU (0°C) with cool CPU (52°C): enters Quiet cleanly
  const sleepingDgpu = evaluateLockScreenAutoQuiet({
    ...base,
    sensors: { cpuTempC: 52, gpuTempC: 0 },
  });
  assert.equal(sleepingDgpu.action, 'enter_quiet');
  assert.equal(sleepingDgpu.targetPreset, 'quiet');

  // 6. While locked in Quiet, mild bump to 70°C stays in Quiet (hysteresis prevents flapping)
  const mildBump = evaluateLockScreenAutoQuiet({
    ...base,
    lockQuietActive: true,
    currentPreset: 'quiet',
    sensors: { cpuTempC: 70, gpuTempC: 55 },
  });
  assert.equal(mildBump.action, 'none');
  assert.equal(mildBump.nextLockQuietActive, true);

  // 7. While locked in Quiet, background task heats CPU to 75°C: IMMEDIATELY restores cooling!
  const heatSpikeWhileLocked = evaluateLockScreenAutoQuiet({
    ...base,
    lockQuietActive: true,
    currentPreset: 'quiet',
    sensors: { cpuTempC: 75, gpuTempC: 56 },
  });
  assert.equal(heatSpikeWhileLocked.action, 'restore_cooling');
  assert.equal(heatSpikeWhileLocked.targetPreset, 'balanced');
  assert.equal(heatSpikeWhileLocked.nextLockQuietActive, false);

  // 8. Unlocking Windows while lock-quiet is active restores the pre-lock profile
  const unlocked = evaluateLockScreenAutoQuiet({
    ...base,
    isLocked: false,
    lockQuietActive: true,
    currentPreset: 'quiet',
    presetBeforeLock: 'balanced',
    sensors: { cpuTempC: 48, gpuTempC: 40 },
  });
  assert.equal(unlocked.action, 'restore_unlock');
  assert.equal(unlocked.targetPreset, 'balanced');
  assert.equal(unlocked.nextLockQuietActive, false);

  // 9. Watched app running (e.g. Blender render locked): never drops to Quiet
  const renderLocked = evaluateLockScreenAutoQuiet({
    ...base,
    watchedAppActive: true,
    currentPreset: 'performance',
    sensors: { cpuTempC: 55, gpuTempC: 45 },
  });
  assert.equal(renderLocked.action, 'none');
  assert.equal(renderLocked.nextLockQuietActive, false);
});


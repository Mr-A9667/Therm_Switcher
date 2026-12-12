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

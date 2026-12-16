import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeExecutableName,
  normalizeMatchPath,
  normalizeWindowsPath,
  isWindowsPathUnderDirectory,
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
  matchesRunningEntry,
  createSimulatedProcessForRule,
  isRuleSimulatedRunning,
  toggleRuleSimulatedProcess,
  removeDeletedRuleFromRunning,
  reconcileRunningEntriesAfterRuleEdit,
  getSimulatedProcessTarget,
  buildBiosHealthCheckReport,
  evaluateTempAutoBoost,
  evaluateLockScreenAutoQuiet,
} from './presetEngine';
import { AppRule, DEFAULT_SETTINGS, PRESET_ORDER } from '../types';
import { generateAppsJsonConfig, generateCSharpTrayApp, generatePowerShellScript } from './scriptGenerator';
import { STORAGE_KEY, loadStoredConfig, saveStoredConfig } from './presetEngine';

test('H4: reject whitespace-only paths but accept an absent or empty folder', () => {
  const draft = { name: 'Demo', executable: 'demo.exe' };
  for (const matchPath of [undefined, '', 'C:/Games']) {
    assert.ok(validateAppRule({ ...draft, matchPath }, []).valid);
  }
  assert.ok(validateAppRule({ ...draft, matchPath: '  \t ' }, []).errors.matchPath);
});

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

  // Substring-based publisher impersonation or partial match is rejected
  assert.equal(
    verifyExecutableIdentity(
      lockedRule,
      'C:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe',
      'Fake CD PROJEKT S.A. Wrapper'
    ),
    false
  );
  assert.equal(
    verifyExecutableIdentity(
      lockedRule,
      'C:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe',
      'CD PROJEKT'
    ),
    false
  );

  // Exact publisher match is case-insensitive and whitespace-normalized
  assert.equal(
    verifyExecutableIdentity(
      lockedRule,
      'c:/games/cyberpunk 2077/bin/x64/cyberpunk2077.exe',
      '  cd   projekt  s.a. '
    ),
    true
  );
});

test('Finding 6.2: normalized Windows path matching enforces directory boundaries and rejects unresolved/spoofed paths', () => {
  const dirRule: AppRule = {
    id: 'r-dir',
    name: 'My Game',
    executable: 'game.exe',
    matchPath: 'C:\\Games\\Game',
    requireExactPath: false,
    targetPreset: 'performance',
    exitPreset: 'default',
    enabled: true,
  };

  const exeRule: AppRule = {
    id: 'r-exe',
    name: 'Exact File Rule',
    executable: 'game.exe',
    matchPath: 'C:\\Games\\Game\\game.exe',
    requireExactPath: false,
    targetPreset: 'performance',
    exitPreset: 'default',
    enabled: true,
  };

  // Exact executable & valid child-directory matches
  assert.equal(verifyExecutableIdentity(dirRule, 'C:\\Games\\Game\\game.exe'), true);
  assert.equal(verifyExecutableIdentity(dirRule, 'C:\\Games\\Game\\bin\\win64\\game.exe'), true);
  assert.equal(verifyExecutableIdentity(exeRule, 'C:\\Games\\Game\\game.exe'), true);
  assert.equal(verifyExecutableIdentity(exeRule, 'C:\\Games\\Game\\sub\\game.exe'), false);

  // Similar-prefix directory and unrelated substring rejection
  assert.equal(verifyExecutableIdentity(dirRule, 'C:\\Games\\GameFake\\game.exe'), false);
  assert.equal(verifyExecutableIdentity(dirRule, 'D:\\Backup\\C\\Games\\Game\\game.exe'), false);
  assert.equal(verifyExecutableIdentity(dirRule, 'C:\\Temp\\Games\\Game\\game.exe'), false);

  // Case-insensitive, trailing separators, mixed separators, and extended-length prefixes
  assert.equal(verifyExecutableIdentity(dirRule, 'c:/games/GAME/Bin/GAME.EXE'), true);
  assert.equal(
    verifyExecutableIdentity(
      { ...dirRule, matchPath: 'C:/Games/Game/' },
      '\\\\?\\C:\\Games\\Game\\game.exe'
    ),
    true
  );
  assert.equal(
    isWindowsPathUnderDirectory('\\\\srv\\share\\Games\\MyGame\\bin', '//srv/share/Games/MyGame/'),
    true
  );
  assert.equal(
    isWindowsPathUnderDirectory('\\\\srv\\share\\Games\\MyGameFake', '\\\\srv\\share\\Games\\MyGame'),
    false
  );

  // Invalid and unresolved paths must not match restricted rules
  assert.equal(verifyExecutableIdentity(dirRule, 'game.exe'), false);
  assert.equal(matchesRunningEntry(dirRule, 'game.exe'), false);
  assert.equal(verifyExecutableIdentity(dirRule, ''), false);
  assert.equal(verifyExecutableIdentity(dirRule, 'C:\\Games\\Game\\game.exe:ads'), false);
  assert.equal(verifyExecutableIdentity(dirRule, 'C:\\Games\\Game\\..\\GameFake\\game.exe'), false);
  assert.equal(normalizeWindowsPath('C:\\Games\\..\\Windows', { rejectTraversal: true }), undefined);
  assert.equal(normalizeWindowsPath('relative\\path\\game.exe'), undefined);

  // Rule validation rejects relative paths and traversal
  const relErr = validateAppRule(
    { name: 'Rel', executable: 'game.exe', matchPath: 'Games\\Game' },
    sampleRules
  );
  assert.equal(relErr.valid, false);
  assert.match(relErr.errors.matchPath ?? '', /rooted Windows/i);
});

test('P1-10: simulator refuses publisher-restricted rules without verified synthetic publisher identity', () => {
  const pubRule: AppRule = {
    id: 'r-pub',
    name: 'Cyberpunk Signed',
    executable: 'Cyberpunk2077.exe',
    matchPath: 'C:\\Games\\Cyberpunk 2077\\bin\\x64',
    requireExactPath: true,
    expectedPublisher: 'CD PROJEKT S.A.',
    targetPreset: 'g_mode',
    exitPreset: 'quiet',
    enabled: true,
  };

  const pubOnlyRule: AppRule = {
    id: 'r-pub-only',
    name: 'Blender Signed',
    executable: 'blender.exe',
    expectedPublisher: 'Blender Foundation',
    targetPreset: 'performance',
    exitPreset: 'quiet',
    enabled: true,
  };

  // String-only entries (with or without path) represent unknown publisher and MUST NOT activate publisher-restricted rules
  assert.equal(matchesRunningEntry(pubRule, 'Cyberpunk2077.exe'), false);
  assert.equal(matchesRunningEntry(pubRule, 'C:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe'), false);
  assert.equal(matchesRunningEntry(pubOnlyRule, 'blender.exe'), false);

  // Explicit unknown or untrusted markers MUST NOT activate even if simulatedPublisher string matches
  assert.equal(
    matchesRunningEntry(pubRule, {
      target: 'C:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe',
      simulatedPublisher: 'CD PROJEKT S.A.',
      publisherTrust: 'unknown',
    }),
    false
  );
  assert.equal(
    matchesRunningEntry(pubRule, {
      target: 'C:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe',
      simulatedPublisher: 'CD PROJEKT S.A.',
      publisherTrust: 'untrusted',
    }),
    false
  );

  // Only explicit synthetic-verified identity with matching path & exact publisher activates
  const syntheticSim = createSimulatedProcessForRule(pubRule);
  assert.equal(syntheticSim.publisherTrust, 'synthetic-verified');
  assert.equal(matchesRunningEntry(pubRule, syntheticSim), true);

  const resolved = resolveActivePreset({
    runningExecutables: ['C:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe'],
    rules: [pubRule],
    settings: DEFAULT_SETTINGS,
    onBattery: false,
  });
  assert.equal(resolved.isAppActive, false);
  assert.equal(resolved.activePreset, 'balanced');

  const resolvedVerified = resolveActivePreset({
    runningExecutables: [syntheticSim],
    rules: [pubRule],
    settings: DEFAULT_SETTINGS,
    onBattery: false,
  });
  assert.equal(resolvedVerified.isAppActive, true);
  assert.equal(resolvedVerified.activePreset, 'g_mode');
  assert.match(resolvedVerified.reason, /synthetic publisher identity/i);
});

test('P1-12: simulator state stays consistent across identical exes in different dirs, overlapping rules, disabled rules, deletion, and exit', () => {
  const launcherA: AppRule = {
    id: 'r-la',
    name: 'Launcher Game A',
    executable: 'launcher.exe',
    matchPath: 'C:\\Games\\GameA',
    targetPreset: 'performance',
    exitPreset: 'quiet',
    enabled: true,
  };
  const launcherB: AppRule = {
    id: 'r-lb',
    name: 'Launcher Tool B',
    executable: 'launcher.exe',
    matchPath: 'D:\\Tools\\ToolB',
    targetPreset: 'balanced',
    exitPreset: 'balanced',
    enabled: true,
  };
  const overlapBlenderBase: AppRule = {
    id: 'r-blend-base',
    name: 'Blender Any',
    executable: 'blender.exe',
    targetPreset: 'balanced',
    exitPreset: 'quiet',
    enabled: true,
  };
  const overlapBlenderExact: AppRule = {
    id: 'r-blend-exact',
    name: 'Blender Studio',
    executable: 'blender.exe',
    matchPath: 'C:\\Program Files\\Blender',
    requireExactPath: true,
    targetPreset: 'g_mode',
    exitPreset: 'keep',
    enabled: true,
  };
  const disabledRule: AppRule = {
    id: 'r-disabled',
    name: 'Disabled Launcher',
    executable: 'launcher.exe',
    targetPreset: 'g_mode',
    exitPreset: 'default',
    enabled: false,
  };

  const rules = [launcherA, launcherB, overlapBlenderBase, overlapBlenderExact, disabledRule];

  // 1. Identical executables in different folders toggle & display independently
  const step1 = toggleRuleSimulatedProcess({ rule: launcherA, runningEntries: [] });
  assert.equal(step1.stopped, false);
  assert.equal(isRuleSimulatedRunning(launcherA, step1.nextRunning), true);
  assert.equal(isRuleSimulatedRunning(launcherB, step1.nextRunning), false);
  assert.equal(isRuleSimulatedRunning(disabledRule, step1.nextRunning), false);

  const step2 = toggleRuleSimulatedProcess({ rule: launcherB, runningEntries: step1.nextRunning });
  assert.equal(isRuleSimulatedRunning(launcherA, step2.nextRunning), true);
  assert.equal(isRuleSimulatedRunning(launcherB, step2.nextRunning), true);

  // Stopping launcherA leaves launcherB running
  const step3 = toggleRuleSimulatedProcess({ rule: launcherA, runningEntries: step2.nextRunning });
  assert.equal(step3.stopped, true);
  assert.equal(isRuleSimulatedRunning(launcherA, step3.nextRunning), false);
  assert.equal(isRuleSimulatedRunning(launcherB, step3.nextRunning), true);

  // 2. Overlapping rules: starting exact Blender activates both base & exact; winningRule determines exit preset; stopping base clears shared running entry
  const blendStart = toggleRuleSimulatedProcess({ rule: overlapBlenderExact, runningEntries: [] });
  assert.equal(isRuleSimulatedRunning(overlapBlenderExact, blendStart.nextRunning), true);
  assert.equal(isRuleSimulatedRunning(overlapBlenderBase, blendStart.nextRunning), true);

  const blendRes = resolveActivePreset({
    runningExecutables: blendStart.nextRunning,
    rules,
    settings: { ...DEFAULT_SETTINGS, overlapProtection: true },
    onBattery: false,
  });
  assert.equal(blendRes.activePreset, 'g_mode');
  assert.equal(blendRes.winningRule?.id, overlapBlenderExact.id);

  const blendStopViaBase = toggleRuleSimulatedProcess({ rule: overlapBlenderBase, runningEntries: blendStart.nextRunning });
  assert.equal(blendStopViaBase.stopped, true);
  assert.equal(isRuleSimulatedRunning(overlapBlenderExact, blendStopViaBase.nextRunning), false);
  assert.equal(isRuleSimulatedRunning(overlapBlenderBase, blendStopViaBase.nextRunning), false);

  // 3. Deleting a rule only removes entries not still watched by remaining enabled rules
  const bothRunning = [...step2.nextRunning, ...blendStart.nextRunning];
  const afterDeleteA = removeDeletedRuleFromRunning(launcherA, [launcherB, overlapBlenderBase, overlapBlenderExact], bothRunning);
  assert.equal(isRuleSimulatedRunning(launcherA, afterDeleteA), false);
  assert.equal(isRuleSimulatedRunning(launcherB, afterDeleteA), true);
  assert.equal(isRuleSimulatedRunning(overlapBlenderExact, afterDeleteA), true);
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

test('Phase 1A.1 (E & F): mismatched exe/full-path rejected, repeated invalid toggles do not orphan entries, and editing active rules reconciles state', () => {
  // Correction E: validateAppRule rejects mismatched executable vs full .exe matchPath
  const mismatchValidation = validateAppRule(
    {
      name: 'Mismatch Test',
      executable: 'demo.exe',
      matchPath: 'C:\\Games\\other.exe',
      requireExactPath: false,
    },
    sampleRules
  );
  assert.equal(mismatchValidation.valid, false);
  assert.match(mismatchValidation.errors.matchPath ?? '', /filename must match/i);

  const matchingValidation = validateAppRule(
    {
      name: 'Exact File Match',
      executable: 'demo.exe',
      matchPath: 'C:\\Games\\DEMO.EXE',
      requireExactPath: true,
    },
    sampleRules
  );
  assert.equal(matchingValidation.valid, true);

  // Mismatched rule constructed outside validation cannot insert orphaned entries on repeated toggles
  const mismatchedRule: AppRule = {
    id: 'r-mismatch',
    name: 'Mismatched Rule',
    executable: 'demo.exe',
    matchPath: 'C:\\Games\\other.exe',
    targetPreset: 'performance',
    exitPreset: 'quiet',
    enabled: true,
  };
  assert.equal(getSimulatedProcessTarget(mismatchedRule), '');
  const toggle1 = toggleRuleSimulatedProcess({ rule: mismatchedRule, runningEntries: [] });
  const toggle2 = toggleRuleSimulatedProcess({ rule: mismatchedRule, runningEntries: toggle1.nextRunning });
  assert.equal(toggle1.nextRunning.length, 0);
  assert.equal(toggle2.nextRunning.length, 0);
  assert.equal(isRuleSimulatedRunning(mismatchedRule, toggle2.nextRunning), false);

  // Correction F: editing an active rule reconciles orphaned entries while preserving overlapping valid rules
  const baseRule: AppRule = {
    id: 'r-base',
    name: 'Blender Base',
    executable: 'blender.exe',
    targetPreset: 'balanced',
    exitPreset: 'quiet',
    enabled: true,
  };
  const studioOld: AppRule = {
    id: 'r-studio',
    name: 'Blender Studio',
    executable: 'blender.exe',
    matchPath: 'C:\\Program Files\\Blender',
    requireExactPath: true,
    targetPreset: 'g_mode',
    exitPreset: 'keep',
    enabled: true,
  };
  const studioMoved: AppRule = {
    ...studioOld,
    matchPath: 'D:\\Apps\\Blender',
  };

  const started = toggleRuleSimulatedProcess({ rule: studioOld, runningEntries: [] }).nextRunning;
  assert.equal(started.length, 1);

  // When overlapping baseRule is still active, editing studioOld -> studioMoved preserves the running entry for baseRule
  const keptForOverlap = reconcileRunningEntriesAfterRuleEdit(
    studioOld,
    studioMoved,
    [baseRule, studioMoved],
    started
  );
  assert.equal(keptForOverlap.length, 1);
  assert.equal(isRuleSimulatedRunning(studioMoved, keptForOverlap), false);
  assert.equal(isRuleSimulatedRunning(baseRule, keptForOverlap), true);

  // When no other enabled rule matches, editing studioOld -> studioMoved removes the orphaned entry
  const prunedWhenNoOverlap = reconcileRunningEntriesAfterRuleEdit(
    studioOld,
    studioMoved,
    [studioMoved],
    started
  );
  assert.equal(prunedWhenNoOverlap.length, 0);
  assert.equal(isRuleSimulatedRunning(studioMoved, prunedWhenNoOverlap), false);
});

test('Phase 1A.2 (G4): loadStoredConfig & export preserve malformed restrictions without weakening and support legacy boolean strings', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  let mockPayload = JSON.stringify({
    rules: [
      {
        id: 'r-ok',
        name: 'Clean Rule',
        executable: 'clean.exe',
        targetPreset: 'performance',
        exitPreset: 'default',
        enabled: true,
      },
      {
        id: 'r-legacy-bool',
        name: 'Legacy Bool',
        executable: 'legacy.exe',
        matchPath: 'C:\\Games\\Legacy',
        requireExactPath: 'true',
        targetPreset: 'g_mode',
        exitPreset: 'quiet',
        enabled: 'true',
      },
      {
        id: 'r-bad-bool-num',
        name: 'Bad Bool Num',
        executable: 'badnum.exe',
        requireExactPath: 1,
        targetPreset: 'g_mode',
        exitPreset: 'quiet',
        enabled: true,
      },
      {
        id: 'r-bad-bool-str',
        name: 'Bad Bool Str',
        executable: 'badstr.exe',
        matchPath: 'C:\\Games\\Scoped',
        requireExactPath: 'invalid',
        targetPreset: 'g_mode',
        exitPreset: 'quiet',
        enabled: 'false',
      },
      {
        id: 'r-ws-path',
        name: 'Whitespace Path',
        executable: 'wspath.exe',
        matchPath: '   ',
        targetPreset: 'g_mode',
        exitPreset: 'quiet',
        enabled: true,
      },
      {
        id: 'r-type-path',
        name: 'NonString Path',
        executable: 'typepath.exe',
        matchPath: 12345,
        targetPreset: 'g_mode',
        exitPreset: 'quiet',
        enabled: true,
      },
      {
        id: 'r-trav-path',
        name: 'Traversal Path',
        executable: 'trav.exe',
        matchPath: 'C:\\Games\\..\\Windows',
        targetPreset: 'g_mode',
        exitPreset: 'quiet',
        enabled: true,
      },
    ],
    settings: DEFAULT_SETTINGS,
  });

  try {
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => (key === STORAGE_KEY ? mockPayload : null),
        setItem: (_: string, value: string) => { mockPayload = value; },
      },
    };

    let loaded = loadStoredConfig();
    for (let i = 0; i < 2; i++) {
      saveStoredConfig(loaded);
      loaded = loadStoredConfig();
    }
    const byExe = new Map(loaded.rules.map((r) => [r.executable, r]));

    assert.equal(byExe.get('clean.exe')?.enabled, true);
    assert.equal(byExe.get('clean.exe')?.matchPath, undefined);
    assert.equal(byExe.get('clean.exe')?.requireExactPath, false);

    assert.equal(byExe.get('legacy.exe')?.enabled, true);
    assert.equal(byExe.get('legacy.exe')?.requireExactPath, true);

    for (const badExe of ['badnum.exe', 'badstr.exe', 'wspath.exe', 'typepath.exe', 'trav.exe']) {
      const bad = byExe.get(badExe);
      assert.ok(bad, `Missing loaded rule for ${badExe}`);
      assert.equal(bad!.enabled, false, `${badExe} must be disabled on load`);
      assert.ok(bad!.invalidRestrictionReason, `${badExe} must record invalidRestrictionReason`);
    }

    assert.equal(byExe.get('badnum.exe')?.intendedEnabled, true);
    assert.equal(byExe.get('badstr.exe')?.intendedEnabled, false);

    // H2: even a direct enable attempt cannot bypass the invalid marker.
    const forced = { ...loaded, rules: loaded.rules.filter(r => r.invalidRestrictionReason)
      .map(r => ({ ...r, enabled: true })) };
    for (const rule of forced.rules) {
      assert.deepEqual(toggleRuleSimulatedProcess({ rule, runningEntries: [] }).nextRunning, []);
    }
    assert.ok(JSON.parse(generateAppsJsonConfig(forced)).apps.every((a: AppRule) => !a.enabled));
    for (const artifact of [generateCSharpTrayApp(forced), generatePowerShellScript(forced)]) {
      assert.doesNotMatch(artifact, /(?:badnum|badstr|wspath|typepath|trav)\.exe/);
    }

    // Invalid rules must NEVER activate in simulator even when matching processes run
    const res = resolveActivePreset({
      runningExecutables: [
        'badnum.exe',
        'C:\\Games\\Scoped\\badstr.exe',
        'wspath.exe',
        'typepath.exe',
        'C:\\Windows\\trav.exe',
      ],
      rules: forced.rules,
      settings: DEFAULT_SETTINGS,
      onBattery: false,
    });
    assert.equal(res.isAppActive, false);
    assert.equal(res.activePreset, 'balanced');

    // Exported apps.json must preserve malformed restrictions without converting them into active unrestricted rules
    const exported = JSON.parse(generateAppsJsonConfig(loaded));
    const exportedByExe = new Map<string, Record<string, unknown>>(
      exported.apps.map((a: Record<string, unknown>) => [String(a.executable), a])
    );
    assert.equal(exportedByExe.get('badnum.exe')?.intendedEnabled, true);
    assert.equal(exportedByExe.get('badstr.exe')?.intendedEnabled, false);
    assert.equal(exportedByExe.get('badnum.exe')?.enabled, false);
    assert.equal(exportedByExe.get('badnum.exe')?.requireExactPath, 1);
    assert.equal(exportedByExe.get('badstr.exe')?.enabled, false);
    assert.equal(exportedByExe.get('badstr.exe')?.requireExactPath, 'invalid');
    assert.equal(exportedByExe.get('wspath.exe')?.enabled, false);
    assert.equal(exportedByExe.get('wspath.exe')?.matchPath, '   ');
    assert.equal(exportedByExe.get('typepath.exe')?.enabled, false);
    assert.equal(exportedByExe.get('typepath.exe')?.matchPath, 12345);

    // The invalid number cannot be displayed in the path input. An ordinary edit
    // of the empty fallback must not silently accept an unrestricted rule.
    const original = byExe.get('typepath.exe')!;
    const draft = { name: 'Renamed', executable: original.executable, matchPath: '' };
    assert.equal(validateAppRule(draft, loaded.rules, original.id).valid, false);
    const repaired = validateAppRule({ ...draft, matchPath: 'C:/Fixed', confirmRepair: true }, loaded.rules, original.id);
    assert.ok(repaired.valid);
    saveStoredConfig({ ...loaded, rules: [{
      id: original.id, ...draft, matchPath: repaired.normalizedMatchPath,
      enabled: original.intendedEnabled === true, targetPreset: original.targetPreset, exitPreset: original.exitPreset,
    }] });
    const [fixed] = loadStoredConfig().rules;
    assert.equal(fixed.invalidRestrictionReason, undefined);
    assert.equal(fixed.rawMatchPathValue, undefined);
    assert.equal(fixed.intendedEnabled, undefined);
    assert.equal(fixed.matchPath, repaired.normalizedMatchPath);
    assert.equal(fixed.enabled, true);
    assert.equal(exportedByExe.get('trav.exe')?.enabled, false);
    assert.equal(exportedByExe.get('trav.exe')?.matchPath, 'C:\\Games\\..\\Windows');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});


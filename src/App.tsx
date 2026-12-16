import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AppWindow,
  Battery,
  Download,
  Menu,
  Plug,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  AppConfig,
  AppRule,
  DEFAULT_SETTINGS,
  DELL_G15_5511_HARDWARE,
  ExitReturnChoice,
  FAILSAFE_CPU_TEMP_C,
  FAILSAFE_GPU_TEMP_C,
  getWmiHexForPreset,
  PRESET_CATALOG,
  SEED_APP_RULES,
  TEMP_AUTOBOOST_COOLDOWN_SECONDS,
  ThermalPreset,
  TransitionEvent,
  WatcherSettings,
} from './types';
import {
  computeThermalSnapshot,
  evaluateTempAutoBoost,
  loadStoredConfig,
  reconcileRunningEntriesAfterRuleEdit,
  removeDeletedRuleFromRunning,
  resolveActivePreset,
  resolveExitTargetPreset,
  RunningProcessInput,
  saveStoredConfig,
  shouldStartLaunchGrace,
  TempAutoBoostState,
  toggleRuleSimulatedProcess,
} from './utils/presetEngine';
import { matchesKeyboardEvent } from './utils/hotkeyParser';
import { PRESET_ACCENTS } from './utils/presetVisuals';
import { OverviewView } from './components/OverviewView';
import { GameRulesView } from './components/GameRulesView';
import { SettingsView } from './components/SettingsView';
import { ExportView } from './components/ExportView';
import { GameRuleModal } from './components/GameRuleModal';
import { InGameOverlay } from './components/InGameOverlay';
import { ThermSwitchLogo } from './components/ThermSwitchLogo';

type NavSection = 'overview' | 'apps' | 'settings' | 'export';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  breadcrumb: string;
  icon: typeof Activity;
}> = [
  { id: 'overview', label: 'Overview', breadcrumb: 'Overview', icon: Activity },
  { id: 'apps', label: 'App Rules', breadcrumb: 'App Rules', icon: AppWindow },
  { id: 'settings', label: 'Watcher Settings', breadcrumb: 'Watcher Settings', icon: SlidersHorizontal },
  { id: 'export', label: 'Windows 11 Installer', breadcrumb: 'Windows 11 Installer', icon: Download },
];

function formatClockTime(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function App() {
  const [config, setConfig] = useState<AppConfig>(() => loadStoredConfig());
  const [activeTab, setActiveTab] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modal & In-Game Overlay state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AppRule | null>(null);
  const [overlayOpen, setOverlayOpen] = useState(false);

  // Local simulator state
  const [runningExecutables, setRunningExecutables] = useState<RunningProcessInput[]>([]);
  const [onBattery, setOnBattery] = useState(false);
  const [manualOverride, setManualOverride] = useState<ThermalPreset | null>(null);
  const [autoSwitchPaused, setAutoSwitchPaused] = useState(false);
  const [pausedHeldPreset, setPausedHeldPreset] = useState<ThermalPreset>(
    () => config.settings.idlePreset
  );
  const [lastIdleReturnPreset, setLastIdleReturnPreset] = useState<ThermalPreset>(
    () => config.settings.idlePreset
  );
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [cooldownHeldPreset, setCooldownHeldPreset] = useState<ThermalPreset | null>(null);
  const [pendingExitPreset, setPendingExitPreset] = useState<ThermalPreset | null>(null);
  const [launchGraceRemaining, setLaunchGraceRemaining] = useState(0);
  const [launchGraceHeldPreset, setLaunchGraceHeldPreset] = useState<ThermalPreset | null>(null);
  const [transitions, setTransitions] = useState<TransitionEvent[]>([]);
  const [osdToast, setOsdToast] = useState<{
    id: number;
    title: string;
    detail: string;
    isGMode: boolean;
    preset: ThermalPreset;
  } | null>(null);
  const [simulatedHeatLoad, setSimulatedHeatLoad] = useState(false);
  const [tempBoostState, setTempBoostState] = useState<TempAutoBoostState>({
    active: false,
    hotSinceMs: null,
    coolSinceMs: null,
  });
  const [tempBoostClockMs, setTempBoostClockMs] = useState(() => Date.now());
  const [thermalHistory, setThermalHistory] = useState<{ cpu: number[]; gpu: number[] }>(() => {
    const initial = computeThermalSnapshot(config.settings.idlePreset, false);
    const offsets = [-1, 0, 1, 0, -1, 0, 0, 1, 0, -1, 0, 1, 0, 0, -1, 0, 1, 0, 0, 0];
    return {
      cpu: offsets.map((d) => initial.cpuTempC + d),
      gpu: offsets.map((d) => initial.gpuTempC + (d > 0 ? 1 : d < 0 ? -1 : 0)),
    };
  });

  // Remembers profile state prior to pressing Dell F9 G-Mode hotkey
  const preGModeManualRef = useRef<ThermalPreset | null | undefined>(undefined);
  const osdTimerRef = useRef<number | null>(null);
  const osdSeqRef = useRef(0);

  useEffect(() => {
    saveStoredConfig(config);
  }, [config]);

  useEffect(() => {
    return () => {
      if (osdTimerRef.current !== null) {
        window.clearTimeout(osdTimerRef.current);
      }
    };
  }, []);

  const triggerOsdToast = useCallback(
    (title: string, detail: string, isGMode: boolean, preset: ThermalPreset = isGMode ? 'g_mode' : 'balanced') => {
      if (osdTimerRef.current !== null) {
        window.clearTimeout(osdTimerRef.current);
      }
      osdSeqRef.current += 1;
      setOsdToast({ id: osdSeqRef.current, title, detail, isGMode, preset });
      osdTimerRef.current = window.setTimeout(() => {
        setOsdToast(null);
        osdTimerRef.current = null;
      }, 1500);
    },
    []
  );

  const resolution = useMemo(
    () =>
      resolveActivePreset({
        runningExecutables,
        rules: config.rules,
        settings: config.settings,
        onBattery,
        manualOverride,
        autoSwitchPaused,
        pausedHeldPreset,
        lastIdleReturnPreset,
      }),
    [
      runningExecutables,
      config.rules,
      config.settings,
      onBattery,
      manualOverride,
      autoSwitchPaused,
      pausedHeldPreset,
      lastIdleReturnPreset,
    ]
  );

  const inLaunchGrace =
    launchGraceRemaining > 0 &&
    launchGraceHeldPreset !== null &&
    resolution.isAppActive &&
    !resolution.batteryBlocked &&
    manualOverride === null &&
    !autoSwitchPaused;

  const inCooldown =
    !inLaunchGrace &&
    cooldownRemaining > 0 &&
    cooldownHeldPreset !== null &&
    !resolution.isAppActive &&
    manualOverride === null;

  const baseDisplayedPreset: ThermalPreset = inLaunchGrace
    ? launchGraceHeldPreset
    : inCooldown
      ? cooldownHeldPreset
      : resolution.activePreset;

  const tempBoostEligible =
    config.settings.tempAutoBoostEnabled &&
    !autoSwitchPaused &&
    manualOverride === null &&
    !resolution.isAppActive &&
    !inLaunchGrace &&
    !inCooldown &&
    !(onBattery && (config.settings.skipOnBattery || config.settings.instantAcPowerReaction));

  const tempBoostActive = tempBoostEligible && tempBoostState.active;

  const displayedPreset: ThermalPreset = tempBoostActive
    ? config.settings.tempAutoBoostPreset
    : baseDisplayedPreset;

  const sensors = useMemo(() => {
    const underLoad =
      runningExecutables.length > 0 ||
      (simulatedHeatLoad && config.settings.tempAutoBoostEnabled && !resolution.isAppActive);
    const base = computeThermalSnapshot(displayedPreset, underLoad);
    if (simulatedHeatLoad && config.settings.tempAutoBoostEnabled && !resolution.isAppActive) {
      return {
        ...base,
        cpuTempC: Math.max(88, config.settings.tempAutoBoostCpuC + 3),
        gpuTempC: Math.max(78, config.settings.tempAutoBoostGpuC + 3),
      };
    }
    return base;
  }, [
    displayedPreset,
    runningExecutables.length,
    simulatedHeatLoad,
    config.settings.tempAutoBoostEnabled,
    config.settings.tempAutoBoostCpuC,
    config.settings.tempAutoBoostGpuC,
    resolution.isAppActive,
  ]);

  // Append live thermal samples whenever sensors shift + gentle 2.5s heartbeat for sparklines
  useEffect(() => {
    setThermalHistory((prev) => ({
      cpu: [...prev.cpu.slice(-19), sensors.cpuTempC],
      gpu: [...prev.gpu.slice(-19), sensors.gpuTempC],
    }));
    const timer = window.setInterval(() => {
      setThermalHistory((prev) => ({
        cpu: [...prev.cpu.slice(-19), sensors.cpuTempC],
        gpu: [...prev.gpu.slice(-19), sensors.gpuTempC],
      }));
    }, 2500);
    return () => window.clearInterval(timer);
  }, [sensors.cpuTempC, sensors.gpuTempC]);

  const tempBoostPendingSeconds =
    tempBoostEligible && !tempBoostState.active && tempBoostState.hotSinceMs !== null
      ? Math.max(
          1,
          Math.ceil(
            config.settings.tempAutoBoostHoldSeconds -
              (tempBoostClockMs - tempBoostState.hotSinceMs) / 1000
          )
        )
      : 0;

  const tempBoostCooldownSeconds =
    tempBoostActive && tempBoostState.coolSinceMs !== null
      ? Math.max(
          1,
          Math.ceil(
            TEMP_AUTOBOOST_COOLDOWN_SECONDS -
              (tempBoostClockMs - tempBoostState.coolSinceMs) / 1000
          )
        )
      : 0;

  const resetTempBoostPreview = useCallback(() => {
    setSimulatedHeatLoad(false);
    setTempBoostState({ active: false, hotSinceMs: null, coolSinceMs: null });
  }, []);

  // Live Temp Auto-Boost simulator tick using the same pure state machine as Windows 11
  useEffect(() => {
    if (!config.settings.tempAutoBoostEnabled) {
      if (simulatedHeatLoad || tempBoostState.active || tempBoostState.hotSinceMs !== null) {
        resetTempBoostPreview();
      }
      return;
    }

    const needsTick =
      simulatedHeatLoad ||
      tempBoostState.active ||
      tempBoostState.hotSinceMs !== null ||
      tempBoostState.coolSinceMs !== null;
    if (!needsTick) return;

    const runStep = () => {
      const nowMs = Date.now();
      setTempBoostClockMs(nowMs);
      setTempBoostState((prev) => {
        const decision = evaluateTempAutoBoost({
          enabled: config.settings.tempAutoBoostEnabled,
          boostPreset: config.settings.tempAutoBoostPreset,
          cpuThresholdC: config.settings.tempAutoBoostCpuC,
          gpuThresholdC: config.settings.tempAutoBoostGpuC,
          holdSeconds: config.settings.tempAutoBoostHoldSeconds,
          sensors,
          nowMs,
          currentPreset: prev.active ? config.settings.tempAutoBoostPreset : baseDisplayedPreset,
          watchedAppActive: resolution.isAppActive,
          onBattery,
          batteryGuardActive: config.settings.skipOnBattery || config.settings.instantAcPowerReaction,
          autoSwitchPaused,
          manualGModeHold: manualOverride !== null,
          prevState: prev,
        });

        return decision.state;
      });
    };

    runStep();
    const timer = window.setInterval(runStep, 500);
    return () => window.clearInterval(timer);
  }, [
    config.settings.tempAutoBoostEnabled,
    config.settings.tempAutoBoostPreset,
    config.settings.tempAutoBoostCpuC,
    config.settings.tempAutoBoostGpuC,
    config.settings.tempAutoBoostHoldSeconds,
    config.settings.skipOnBattery,
    config.settings.instantAcPowerReaction,
    simulatedHeatLoad,
    tempBoostState.active,
    tempBoostState.hotSinceMs,
    tempBoostState.coolSinceMs,
    sensors,
    baseDisplayedPreset,
    resolution.isAppActive,
    onBattery,
    autoSwitchPaused,
    manualOverride,
    resetTempBoostPreview,
  ]);

  const prevTempBoostActiveRef = useRef(false);
  useEffect(() => {
    const wasActive = prevTempBoostActiveRef.current;
    prevTempBoostActiveRef.current = tempBoostActive;
    if (!wasActive && tempBoostActive && config.settings.showGModeOsdToast && !overlayOpen) {
      const boostLabel = PRESET_CATALOG[config.settings.tempAutoBoostPreset].label;
      triggerOsdToast(
        `Temp Auto-Boost: ${boostLabel}`,
        `BIOS ${getWmiHexForPreset(config.settings.tempAutoBoostPreset, config.settings.wmiTable)} · Sustained ${sensors.cpuTempC}°C/${sensors.gpuTempC}°C`,
        config.settings.tempAutoBoostPreset === 'g_mode',
        config.settings.tempAutoBoostPreset
      );
    }
  }, [
    tempBoostActive,
    config.settings.showGModeOsdToast,
    config.settings.tempAutoBoostPreset,
    config.settings.wmiTable,
    overlayOpen,
    sensors.cpuTempC,
    sensors.gpuTempC,
    triggerOsdToast,
  ]);

  const cancelLaunchGrace = useCallback(() => {
    setLaunchGraceRemaining(0);
    setLaunchGraceHeldPreset(null);
  }, []);

  const handleToggleGModeKey = useCallback(() => {
    cancelLaunchGrace();
    setCooldownRemaining(0);
    setCooldownHeldPreset(null);
    setPendingExitPreset(null);
    resetTempBoostPreview();

    const idleFallback: ThermalPreset =
      onBattery && config.settings.instantAcPowerReaction
        ? config.settings.batteryIdlePreset
        : config.settings.idlePreset;

    if (displayedPreset === 'g_mode') {
      let restoredTarget: ThermalPreset = idleFallback;
      if (manualOverride === 'g_mode') {
        const restoreManual = preGModeManualRef.current ?? null;
        preGModeManualRef.current = undefined;
        setManualOverride(restoreManual);
        restoredTarget = restoreManual ?? idleFallback;
      } else {
        // G-Mode is active from a running app rule; toggle off to idle return profile
        preGModeManualRef.current = null;
        setManualOverride(idleFallback);
        restoredTarget = idleFallback;
      }

      if (config.settings.showGModeOsdToast && !overlayOpen) {
        triggerOsdToast(
          'G-Mode OFF',
          `Restored ${PRESET_CATALOG[restoredTarget].label} (${getWmiHexForPreset(restoredTarget, config.settings.wmiTable)})`,
          false,
          restoredTarget
        );
      }
    } else {
      if (onBattery && (config.settings.skipOnBattery || config.settings.instantAcPowerReaction)) {
        if (config.settings.showGModeOsdToast && !overlayOpen) {
          triggerOsdToast(
            'G-Mode Blocked (Battery)',
            'Plug in AC power to enable Dell G15 G-Mode',
            false,
            displayedPreset
          );
        }
        return;
      }
      preGModeManualRef.current = manualOverride;
      setManualOverride('g_mode');

      if (config.settings.showGModeOsdToast && !overlayOpen) {
        triggerOsdToast(
          'G-Mode ON',
          `BIOS ${getWmiHexForPreset('g_mode', config.settings.wmiTable)} · Stock Max Cooling`,
          true,
          'g_mode'
        );
      }
    }
  }, [
    cancelLaunchGrace,
    resetTempBoostPreview,
    displayedPreset,
    manualOverride,
    onBattery,
    config.settings.idlePreset,
    config.settings.batteryIdlePreset,
    config.settings.skipOnBattery,
    config.settings.instantAcPowerReaction,
    config.settings.showGModeOsdToast,
    config.settings.wmiTable,
    overlayOpen,
    triggerOsdToast,
  ]);

  // Global keyboard shortcuts: Overlay hotkey & Dell G15 G-Mode trigger
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (modalOpen) return;
      if (document.body.dataset.recordingHotkey === '1') return;

      const target = event.target as HTMLElement | null;
      const isTextInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTextInput && !event.altKey && !event.ctrlKey && event.key !== 'F9') return;

      if (matchesKeyboardEvent(config.settings.overlayHotkey, event)) {
        event.preventDefault();
        setOverlayOpen((prev) => !prev);
        return;
      }

      if (config.settings.enableGModeKey && matchesKeyboardEvent(config.settings.gModeKeyBinding, event)) {
        event.preventDefault();
        handleToggleGModeKey();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    modalOpen,
    config.settings.overlayHotkey,
    config.settings.enableGModeKey,
    config.settings.gModeKeyBinding,
    handleToggleGModeKey,
  ]);

  const prevPresetRef = useRef<ThermalPreset>(displayedPreset);

  useEffect(() => {
    const previous = prevPresetRef.current;
    if (previous !== displayedPreset) {
      const reason = tempBoostActive
        ? `Temp Auto-Boost: sustained heat above ${config.settings.tempAutoBoostCpuC}°C CPU / ${config.settings.tempAutoBoostGpuC}°C GPU.`
        : inCooldown
          ? `Holding ${PRESET_CATALOG[displayedPreset].label} during exit cooldown.`
          : resolution.reason;

      setTransitions((curr) => [
        {
          id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatClockTime(),
          previousPreset: previous,
          nextPreset: displayedPreset,
          reason,
        },
        ...curr.slice(0, 19),
      ]);
      prevPresetRef.current = displayedPreset;
    }
  }, [
    displayedPreset,
    inCooldown,
    tempBoostActive,
    config.settings.tempAutoBoostCpuC,
    config.settings.tempAutoBoostGpuC,
    resolution.reason,
  ]);

  useEffect(() => {
    if (cooldownRemaining <= 0) {
      setCooldownHeldPreset(null);
      setPendingExitPreset(null);
      return;
    }
    const timer = window.setInterval(() => {
      setCooldownRemaining((prev) => {
        if (prev <= 1) {
          setCooldownHeldPreset(null);
          setPendingExitPreset(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownRemaining]);

  useEffect(() => {
    if (launchGraceRemaining <= 0) {
      setLaunchGraceHeldPreset(null);
      return;
    }
    if (
      !resolution.isAppActive ||
      resolution.batteryBlocked ||
      manualOverride !== null ||
      autoSwitchPaused
    ) {
      setLaunchGraceRemaining(0);
      setLaunchGraceHeldPreset(null);
      return;
    }
    const timer = window.setInterval(() => {
      setLaunchGraceRemaining((prev) => {
        if (prev <= 1) {
          setLaunchGraceHeldPreset(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    launchGraceRemaining,
    resolution.isAppActive,
    resolution.batteryBlocked,
    manualOverride,
    autoSwitchPaused,
  ]);

  const applyExitTransitionForIdle = (exitedRule: AppRule | undefined, nextRules: AppRule[], nextRunning: RunningProcessInput[]) => {
    const nextResolution = resolveActivePreset({
      runningExecutables: nextRunning,
      rules: nextRules,
      settings: config.settings,
      onBattery,
      manualOverride,
      autoSwitchPaused,
      pausedHeldPreset,
      lastIdleReturnPreset,
    });

    if (!nextResolution.isAppActive && inLaunchGrace) {
      cancelLaunchGrace();
      return;
    }

    if (manualOverride === null && !autoSwitchPaused && resolution.isAppActive && !nextResolution.isAppActive) {
      const exitTarget = resolveExitTargetPreset(exitedRule, config.settings);
      if (exitTarget === null) {
        setLastIdleReturnPreset(resolution.activePreset);
        setCooldownRemaining(0);
        setCooldownHeldPreset(null);
        setPendingExitPreset(null);
      } else {
        setLastIdleReturnPreset(exitTarget);
        if (resolution.activePreset !== exitTarget && config.settings.exitCooldownSeconds > 0) {
          setCooldownHeldPreset(resolution.activePreset);
          setPendingExitPreset(exitTarget);
          setCooldownRemaining(config.settings.exitCooldownSeconds);
        }
      }
    }
  };

  const handleToggleProcess = (rule: AppRule) => {
    const { nextRunning, stopped } = toggleRuleSimulatedProcess({
      rule,
      runningEntries: runningExecutables,
    });

    if (stopped) {
      const exitedRule = resolution.winningRule ?? rule;
      applyExitTransitionForIdle(exitedRule, config.rules, nextRunning);
      setRunningExecutables(nextRunning);
    } else {
      const nextResolution = resolveActivePreset({
        runningExecutables: nextRunning,
        rules: config.rules,
        settings: config.settings,
        onBattery,
        manualOverride,
        autoSwitchPaused,
        pausedHeldPreset,
        lastIdleReturnPreset,
      });

      if (
        !inLaunchGrace &&
        shouldStartLaunchGrace({
          wasAppActive: resolution.isAppActive,
          inExitCooldown: inCooldown,
          nextIsAppActive: nextResolution.isAppActive,
          nextBatteryBlocked: nextResolution.batteryBlocked,
          manualOverride,
          autoSwitchPaused,
          currentPreset: displayedPreset,
          nextTargetPreset: nextResolution.activePreset,
          launchGraceDelaySeconds: config.settings.launchGraceDelaySeconds,
        })
      ) {
        setLaunchGraceHeldPreset(displayedPreset);
        setLaunchGraceRemaining(config.settings.launchGraceDelaySeconds);
      }

      resetTempBoostPreview();
      setCooldownRemaining(0);
      setCooldownHeldPreset(null);
      setPendingExitPreset(null);
      setRunningExecutables(nextRunning);
    }
  };

  const handleStopAllProcesses = () => {
    if (inLaunchGrace) {
      cancelLaunchGrace();
      setRunningExecutables([]);
      return;
    }

    if (manualOverride === null && !autoSwitchPaused && resolution.isAppActive) {
      const primaryRule = resolution.winningRule ?? resolution.matchedRules[0];
      const exitTarget = resolveExitTargetPreset(primaryRule, config.settings);
      if (exitTarget === null) {
        setLastIdleReturnPreset(resolution.activePreset);
        setCooldownRemaining(0);
        setCooldownHeldPreset(null);
        setPendingExitPreset(null);
      } else {
        setLastIdleReturnPreset(exitTarget);
        if (resolution.activePreset !== exitTarget && config.settings.exitCooldownSeconds > 0) {
          setCooldownHeldPreset(resolution.activePreset);
          setPendingExitPreset(exitTarget);
          setCooldownRemaining(config.settings.exitCooldownSeconds);
        }
      }
    }
    setRunningExecutables([]);
  };

  const handleSelectManualProfile = (preset: ThermalPreset | null) => {
    preGModeManualRef.current = undefined;
    cancelLaunchGrace();
    setCooldownRemaining(0);
    setCooldownHeldPreset(null);
    setPendingExitPreset(null);
    resetTempBoostPreview();
    setManualOverride(preset);
    if (preset !== null && config.settings.showGModeOsdToast && !overlayOpen) {
      const label = PRESET_CATALOG[preset].label;
      const hex = getWmiHexForPreset(preset, config.settings.wmiTable);
      triggerOsdToast(
        preset === 'g_mode' ? 'G-Mode ON' : `Profile: ${label}`,
        preset === 'g_mode'
          ? `BIOS ${hex} · Stock Max Cooling`
          : `Dell G15 5511 · BIOS ${hex}`,
        preset === 'g_mode',
        preset
      );
    }
  };

  const handleToggleAutoSwitchPaused = () => {
    cancelLaunchGrace();
    setCooldownRemaining(0);
    setCooldownHeldPreset(null);
    setPendingExitPreset(null);
    if (!autoSwitchPaused) {
      setPausedHeldPreset(displayedPreset);
      resetTempBoostPreview();
      setManualOverride(null);
      setAutoSwitchPaused(true);
    } else {
      setAutoSwitchPaused(false);
    }
  };

  const handleSaveRule = (draft: Omit<AppRule, 'id'>, editingId?: string) => {
    if (editingId) {
      const previousRule = config.rules.find((r) => r.id === editingId);
      const updatedRule: AppRule = { ...draft, id: editingId };
      const nextRules = config.rules.map((r) => (r.id === editingId ? updatedRule : r));
      if (previousRule) {
        const nextRunning = reconcileRunningEntriesAfterRuleEdit(
          previousRule,
          updatedRule,
          nextRules,
          runningExecutables
        );
        if (nextRunning.length !== runningExecutables.length) {
          applyExitTransitionForIdle(resolution.winningRule ?? previousRule, nextRules, nextRunning);
          setRunningExecutables(nextRunning);
        }
      }
      setConfig((prev) => ({
        ...prev,
        rules: prev.rules.map((r) => (r.id === editingId ? { ...draft, id: editingId } : r)),
      }));
      return;
    }

    setConfig((prev) => {
      const newRule: AppRule = {
        ...draft,
        id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      return {
        ...prev,
        rules: [newRule, ...prev.rules],
      };
    });
  };

  const handleToggleRule = (id: string) => {
    const target = config.rules.find((r) => r.id === id);
    if (target?.invalidRestrictionReason) return;
    const nextRules = config.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r));
    if (target && target.enabled) {
      const nextRunning = removeDeletedRuleFromRunning(target, nextRules, runningExecutables);
      applyExitTransitionForIdle(resolution.winningRule ?? target, nextRules, nextRunning);
      setRunningExecutables(nextRunning);
    }
    setConfig((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
    }));
  };

  const handleChangeRulePreset = (id: string, targetPreset: ThermalPreset) => {
    setConfig((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === id ? { ...r, targetPreset } : r)),
    }));
  };

  const handleChangeRuleExitPreset = (id: string, exitPreset: ExitReturnChoice) => {
    setConfig((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === id ? { ...r, exitPreset } : r)),
    }));
  };

  const handleDeleteRule = (id: string) => {
    const target = config.rules.find((r) => r.id === id);
    const nextRules = config.rules.filter((r) => r.id !== id);
    if (target) {
      const nextRunning = removeDeletedRuleFromRunning(target, nextRules, runningExecutables);
      applyExitTransitionForIdle(resolution.winningRule ?? target, nextRules, nextRunning);
      setRunningExecutables(nextRunning);
    }
    setConfig((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== id),
    }));
  };

  const handleUpdateSettings = (patch: Partial<WatcherSettings>) => {
    if (patch.idlePreset) {
      setLastIdleReturnPreset(patch.idlePreset);
    }
    setConfig((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleResetDefaults = () => {
    preGModeManualRef.current = undefined;
    setRunningExecutables([]);
    cancelLaunchGrace();
    setCooldownRemaining(0);
    setCooldownHeldPreset(null);
    setPendingExitPreset(null);
    resetTempBoostPreview();
    setManualOverride(null);
    setAutoSwitchPaused(false);
    setPausedHeldPreset(DEFAULT_SETTINGS.idlePreset);
    setOsdToast(null);
    setOnBattery(false);
    setLastIdleReturnPreset(DEFAULT_SETTINGS.idlePreset);
    // Resetting rules and preferences does not acknowledge a change in signing policy.
    setConfig(prev => ({
      rules: SEED_APP_RULES,
      settings: { ...DEFAULT_SETTINGS, signInstalledBinary: prev.settings.signInstalledBinary },
    }));
  };

  const openAddModal = () => {
    setEditingRule(null);
    setModalOpen(true);
  };

  const openEditModal = (rule: AppRule) => {
    setEditingRule(rule);
    setModalOpen(true);
  };

  const handlePreviewOsd = useCallback(() => {
    if (overlayOpen) {
      setOverlayOpen(false);
    }
    const label = PRESET_CATALOG[displayedPreset].label;
    const hex = getWmiHexForPreset(displayedPreset, config.settings.wmiTable);
    const cornerLabel =
      config.settings.overlayCorner === 'top-left'
        ? 'Top Left'
        : config.settings.overlayCorner === 'bottom-left'
          ? 'Bottom Left'
          : config.settings.overlayCorner === 'bottom-right'
            ? 'Bottom Right'
            : 'Top Right';
    triggerOsdToast(
      displayedPreset === 'g_mode' ? 'G-Mode ON' : `Profile: ${label}`,
      `BIOS ${hex} · ${cornerLabel} OSD Preview`,
      displayedPreset === 'g_mode',
      displayedPreset
    );
  }, [
    overlayOpen,
    displayedPreset,
    config.settings.wmiTable,
    config.settings.overlayCorner,
    triggerOsdToast,
  ]);

  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  const handleNavClick = (tab: NavSection) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const handleSetOnBattery = (nextOnBattery: boolean) => {
    if (nextOnBattery && (config.settings.skipOnBattery || config.settings.instantAcPowerReaction)) {
      cancelLaunchGrace();
      setCooldownRemaining(0);
      setCooldownHeldPreset(null);
      setPendingExitPreset(null);
      resetTempBoostPreview();
    }
    setOnBattery(nextOnBattery);
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#F1F5F9] lg:flex">
      {/* Desktop Dark Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:border-r lg:border-[#1F2937] lg:bg-[#0E131E]">
        <div className="flex h-16 items-center gap-2.5 border-b border-[#1F2937] px-5">
          <ThermSwitchLogo className="h-7 w-7 shrink-0" />
          <span className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap">
            ThermSwitch
          </span>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 space-y-1 p-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1D4ED8]/20 text-[#93C5FD]'
                    : 'text-[#94A3B8] hover:bg-[#161E2E] hover:text-[#F8FAFC]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div
          className="border-t border-[#1F2937] px-5 py-4 text-xs"
          data-testid="sidebar-hardware-footer"
        >
          <p className="font-medium text-[#E2E8F0]">{DELL_G15_5511_HARDWARE.model}</p>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
            {onBattery ? (
              <Battery className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
            ) : (
              <Plug className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
            )}
            <span className={onBattery ? 'text-[#FDE68A]' : 'text-[#CBD5E1]'}>
              {onBattery ? 'On Battery' : 'AC Power'}
            </span>
            <span aria-hidden="true" className="text-[#334155]">·</span>
            <span className="truncate font-mono text-[#94A3B8]">
              {PRESET_CATALOG[displayedPreset].label}{' '}
              {getWmiHexForPreset(displayedPreset, config.settings.wmiTable)}
            </span>
          </div>
          <p className="mt-1 font-mono text-[11px] text-[#64748B] tabular-nums">
            {config.settings.tempAutoBoostEnabled
              ? tempBoostActive
                ? `Temp Boost active · ${PRESET_CATALOG[config.settings.tempAutoBoostPreset].label}`
                : `Temp Boost armed · ${config.settings.tempAutoBoostCpuC}°C/${config.settings.tempAutoBoostGpuC}°C`
              : `Fail-Safe ${FAILSAFE_CPU_TEMP_C}°C/${FAILSAFE_GPU_TEMP_C}°C · Win 11`}
          </p>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-black/65"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-64 max-w-[80vw] flex-col border-r border-[#1F2937] bg-[#0E131E] shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-[#1F2937] px-5">
              <div className="flex items-center gap-2.5">
                <ThermSwitchLogo className="h-6 w-6 shrink-0" />
                <span className="font-display text-base font-bold tracking-tight text-[#F8FAFC]">
                  ThermSwitch
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="flex h-9 w-9 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#F8FAFC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 space-y-1 p-4">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1D4ED8]/20 text-[#93C5FD]'
                        : 'text-[#94A3B8] hover:bg-[#161E2E] hover:text-[#F8FAFC]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#1F2937] bg-[#0E131E] px-4 sm:px-6 lg:h-16 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-9 w-9 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#F8FAFC] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-sm">
              <ThermSwitchLogo className="h-6 w-6 shrink-0 lg:hidden" />
              <span className="font-display font-semibold text-[#F8FAFC] whitespace-nowrap lg:hidden">
                ThermSwitch
              </span>
              <span aria-hidden="true" className="text-[#334155] lg:hidden">/</span>
              <span className="hidden text-[#64748B] whitespace-nowrap lg:inline">
                Dell G15 5511
              </span>
              <span aria-hidden="true" className="hidden text-[#334155] lg:inline">/</span>
              <h1 className="truncate font-display text-sm font-semibold text-[#F8FAFC] sm:text-base">
                {currentNav.breadcrumb}
              </h1>
            </div>
          </div>

          <div className="flex items-center shrink-0">
            {activeTab === 'settings' ? (
              <button
                key="cta-export"
                type="button"
                onClick={() => setActiveTab('export')}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] sm:text-sm whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                Windows 11 Installer
              </button>
            ) : activeTab === 'export' ? (
              <button
                key="cta-manage-apps"
                type="button"
                onClick={() => setActiveTab('apps')}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#334155] bg-[#161E2E] px-4 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white sm:text-sm whitespace-nowrap shrink-0"
              >
                Manage Apps
              </button>
            ) : (
              <button
                key="cta-add-app"
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] sm:text-sm whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Add App
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {activeTab === 'overview' && (
            <OverviewView
              rules={config.rules}
              settings={config.settings}
              runningExecutables={runningExecutables}
              onBattery={onBattery}
              manualOverride={manualOverride}
              autoSwitchPaused={autoSwitchPaused}
              inLaunchGrace={inLaunchGrace}
              launchGraceRemaining={launchGraceRemaining}
              cooldownRemaining={cooldownRemaining}
              pendingExitPreset={pendingExitPreset}
              displayedPreset={displayedPreset}
              sensors={sensors}
              thermalHistory={thermalHistory}
              resolution={resolution}
              transitions={transitions}
              overlayOpen={overlayOpen}
              simulatedHeatLoad={simulatedHeatLoad}
              tempBoostActive={tempBoostActive}
              tempBoostPendingSeconds={tempBoostPendingSeconds}
              tempBoostCooldownSeconds={tempBoostCooldownSeconds}
              onToggleSimulatedHeat={() => {
                if (manualOverride !== null) setManualOverride(null);
                if (autoSwitchPaused) setAutoSwitchPaused(false);
                if (onBattery && (config.settings.skipOnBattery || config.settings.instantAcPowerReaction)) {
                  setOnBattery(false);
                }
                setSimulatedHeatLoad((prev) => !prev);
              }}
              onToggleOverlay={() => setOverlayOpen((prev) => !prev)}
              onToggleGModeKey={handleToggleGModeKey}
              onToggleAutoSwitchPaused={handleToggleAutoSwitchPaused}
              onToggleProcess={handleToggleProcess}
              onStopAllProcesses={handleStopAllProcesses}
              onSetOnBattery={handleSetOnBattery}
              onSelectManualProfile={handleSelectManualProfile}
              onSkipLaunchGrace={cancelLaunchGrace}
              onSkipCooldown={() => {
                setCooldownRemaining(0);
                setCooldownHeldPreset(null);
                setPendingExitPreset(null);
              }}
              onClearTransitions={() => setTransitions([])}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'apps' && (
            <GameRulesView
              rules={config.rules}
              idlePreset={config.settings.idlePreset}
              autoRevertOnExit={config.settings.autoRevertOnExit}
              onOpenAddModal={openAddModal}
              onEditRule={openEditModal}
              onToggleRule={handleToggleRule}
              onChangeRulePreset={handleChangeRulePreset}
              onChangeRuleExitPreset={handleChangeRuleExitPreset}
              onDeleteRule={handleDeleteRule}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={config.settings}
              activePreset={displayedPreset}
              sensors={sensors}
              overlayOpen={overlayOpen}
              onPreviewOsd={handlePreviewOsd}
              onToggleOverlay={() => setOverlayOpen((prev) => !prev)}
              onUpdateSettings={handleUpdateSettings}
              onResetDefaults={handleResetDefaults}
            />
          )}

          {activeTab === 'export' && (
            <ExportView
              config={config}
              onAcknowledge={() => handleUpdateSettings({ signInstalledBinary: undefined })}
            />
          )}
        </main>
      </div>

      {/* Floating Focus-Free Edge-Tucking In-Game Overlay */}
      <InGameOverlay
        isOpen={overlayOpen}
        activePreset={displayedPreset}
        sensors={sensors}
        hotkey={config.settings.overlayHotkey}
        corner={config.settings.overlayCorner}
        autoTuckSeconds={config.settings.overlayAutoTuckSeconds}
        onSelectProfile={(preset) => handleSelectManualProfile(preset)}
        onClose={() => setOverlayOpen(false)}
      />

      {/* 1.5s Focus-Free Animated OSD Capsule Preview */}
      {osdToast && !overlayOpen && (
        <div
          key={osdToast.id}
          role="status"
          aria-live="polite"
          data-testid="gmode-osd-toast"
          className={`animate-osd-capsule pointer-events-none fixed z-50 min-w-[252px] overflow-hidden rounded-2xl border bg-[#0E131E]/95 shadow-[0_18px_42px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md ${
            PRESET_ACCENTS[osdToast.preset].osdBorderClass
          } ${
            config.settings.overlayCorner === 'top-left'
              ? 'top-20 left-4'
              : config.settings.overlayCorner === 'bottom-left'
                ? 'bottom-5 left-4'
                : config.settings.overlayCorner === 'bottom-right'
                  ? 'bottom-5 right-4'
                  : 'top-20 right-4'
          }`}
        >
          <div className="flex items-center gap-3 px-4 py-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#151D2E]">
              <ThermSwitchLogo className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <p
                className={`truncate text-xs font-semibold tracking-wide ${
                  PRESET_ACCENTS[osdToast.preset].osdTitleClass
                }`}
              >
                {osdToast.title}
              </p>
              <p className="mt-0.5 truncate font-mono text-[11px] text-[#94A3B8]">
                {osdToast.detail}
              </p>
            </div>
          </div>
          <div className="h-[2px] w-full bg-[#1E293B]">
            <div
              className={`animate-osd-drain h-full w-full ${
                PRESET_ACCENTS[osdToast.preset].osdBarClass
              }`}
            />
          </div>
        </div>
      )}

      <GameRuleModal
        isOpen={modalOpen}
        editingRule={editingRule}
        existingRules={config.rules}
        defaultPreset={config.settings.defaultAppPreset}
        idlePreset={config.settings.idlePreset}
        wmiTable={config.settings.wmiTable}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveRule}
      />
    </div>
  );
}

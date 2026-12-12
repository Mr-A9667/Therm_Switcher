import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AppWindow,
  Download,
  Menu,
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
  getWmiHexForPreset,
  PRESET_CATALOG,
  SEED_APP_RULES,
  ThermalPreset,
  TransitionEvent,
  WatcherSettings,
} from './types';
import {
  computeThermalSnapshot,
  loadStoredConfig,
  resolveActivePreset,
  resolveExitTargetPreset,
  saveStoredConfig,
  shouldStartLaunchGrace,
} from './utils/presetEngine';
import { matchesKeyboardEvent } from './utils/hotkeyParser';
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
  const [runningExecutables, setRunningExecutables] = useState<string[]>([]);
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
    title: string;
    detail: string;
    isGMode: boolean;
  } | null>(null);

  // Remembers profile state prior to pressing Dell F9 G-Mode hotkey
  const preGModeManualRef = useRef<ThermalPreset | null | undefined>(undefined);
  const osdTimerRef = useRef<number | null>(null);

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

  const triggerOsdToast = useCallback((title: string, detail: string, isGMode: boolean) => {
    if (osdTimerRef.current !== null) {
      window.clearTimeout(osdTimerRef.current);
    }
    setOsdToast({ title, detail, isGMode });
    osdTimerRef.current = window.setTimeout(() => {
      setOsdToast(null);
      osdTimerRef.current = null;
    }, 1500);
  }, []);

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

  const displayedPreset: ThermalPreset = inLaunchGrace
    ? launchGraceHeldPreset
    : inCooldown
      ? cooldownHeldPreset
      : resolution.activePreset;

  const sensors = useMemo(
    () => computeThermalSnapshot(displayedPreset, runningExecutables.length > 0),
    [displayedPreset, runningExecutables.length]
  );

  const cancelLaunchGrace = useCallback(() => {
    setLaunchGraceRemaining(0);
    setLaunchGraceHeldPreset(null);
  }, []);

  const handleToggleGModeKey = useCallback(() => {
    cancelLaunchGrace();
    setCooldownRemaining(0);
    setCooldownHeldPreset(null);
    setPendingExitPreset(null);

    if (displayedPreset === 'g_mode') {
      let restoredTarget: ThermalPreset = config.settings.idlePreset;
      if (manualOverride === 'g_mode') {
        const restoreManual = preGModeManualRef.current ?? null;
        preGModeManualRef.current = undefined;
        setManualOverride(restoreManual);
        restoredTarget = restoreManual ?? config.settings.idlePreset;
      } else {
        // G-Mode is active from a running app rule; toggle off to idle return profile
        preGModeManualRef.current = null;
        setManualOverride(config.settings.idlePreset);
        restoredTarget = config.settings.idlePreset;
      }

      if (config.settings.showGModeOsdToast && !overlayOpen) {
        triggerOsdToast(
          'G-Mode OFF',
          `Restored ${PRESET_CATALOG[restoredTarget].label} (${getWmiHexForPreset(restoredTarget, config.settings.wmiTable)})`,
          false
        );
      }
    } else {
      if (onBattery && (config.settings.skipOnBattery || config.settings.instantAcPowerReaction)) {
        if (config.settings.showGModeOsdToast && !overlayOpen) {
          triggerOsdToast(
            'G-Mode Blocked (Battery)',
            'Plug in AC power to enable Dell G15 G-Mode',
            false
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
          true
        );
      }
    }
  }, [
    cancelLaunchGrace,
    displayedPreset,
    manualOverride,
    onBattery,
    config.settings.idlePreset,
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
      const reason = inCooldown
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
  }, [displayedPreset, inCooldown, resolution.reason]);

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

  const handleToggleProcess = (executable: string) => {
    const lower = executable.toLowerCase();
    const isCurrentlyRunning = runningExecutables.some((e) => e.toLowerCase() === lower);

    if (isCurrentlyRunning) {
      const nextRunning = runningExecutables.filter((e) => e.toLowerCase() !== lower);
      const exitedRule = config.rules.find((r) => r.executable.toLowerCase() === lower);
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

      if (!nextResolution.isAppActive && inLaunchGrace) {
        // Exited before Launch Grace Delay completed: cancel cleanly with zero profile switch or exit cooldown
        cancelLaunchGrace();
      } else if (manualOverride === null && !autoSwitchPaused && resolution.isAppActive && !nextResolution.isAppActive) {
        const exitTarget = resolveExitTargetPreset(exitedRule, config.settings);
        if (exitTarget === null) {
          // Auto-revert disabled or per-app rule is "keep": hold current profile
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
      setRunningExecutables(nextRunning);
    } else {
      const nextRunning = [...runningExecutables, executable];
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
      const primaryRule = resolution.matchedRules[0];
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
    setManualOverride(preset);
  };

  const handleToggleAutoSwitchPaused = () => {
    cancelLaunchGrace();
    setCooldownRemaining(0);
    setCooldownHeldPreset(null);
    setPendingExitPreset(null);
    if (!autoSwitchPaused) {
      setPausedHeldPreset(displayedPreset);
      setManualOverride(null);
      setAutoSwitchPaused(true);
    } else {
      setAutoSwitchPaused(false);
    }
  };

  const handleSaveRule = (draft: Omit<AppRule, 'id'>, editingId?: string) => {
    setConfig((prev) => {
      if (editingId) {
        return {
          ...prev,
          rules: prev.rules.map((r) => (r.id === editingId ? { ...draft, id: editingId } : r)),
        };
      }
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
    if (target) {
      setRunningExecutables((curr) =>
        curr.filter((e) => e.toLowerCase() !== target.executable.toLowerCase())
      );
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
    setManualOverride(null);
    setAutoSwitchPaused(false);
    setPausedHeldPreset(DEFAULT_SETTINGS.idlePreset);
    setOsdToast(null);
    setOnBattery(false);
    setLastIdleReturnPreset(DEFAULT_SETTINGS.idlePreset);
    setConfig({
      rules: SEED_APP_RULES,
      settings: DEFAULT_SETTINGS,
    });
  };

  const openAddModal = () => {
    setEditingRule(null);
    setModalOpen(true);
  };

  const openEditModal = (rule: AppRule) => {
    setEditingRule(rule);
    setModalOpen(true);
  };

  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  const handleNavClick = (tab: NavSection) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const handleSetOnBattery = (nextOnBattery: boolean) => {
    if (nextOnBattery && config.settings.instantAcPowerReaction) {
      cancelLaunchGrace();
      setCooldownRemaining(0);
      setCooldownHeldPreset(null);
      setPendingExitPreset(null);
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

        <div className="border-t border-[#1F2937] px-6 py-4 text-xs text-[#64748B]">
          <p className="font-medium text-[#CBD5E1]">{DELL_G15_5511_HARDWARE.model}</p>
          <p className="mt-1 leading-relaxed">
            Windows 11 · Zero telemetry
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
              resolution={resolution}
              transitions={transitions}
              overlayOpen={overlayOpen}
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
              onUpdateSettings={handleUpdateSettings}
              onResetDefaults={handleResetDefaults}
            />
          )}

          {activeTab === 'export' && <ExportView config={config} />}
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

      {/* 1.5s Focus-Free G-Mode OSD Edge Toast Preview */}
      {osdToast && !overlayOpen && (
        <div
          role="status"
          aria-live="polite"
          data-testid="gmode-osd-toast"
          className={`pointer-events-none fixed z-50 rounded-md border bg-[#0E131E]/95 px-4 py-2.5 shadow-2xl backdrop-blur-sm ${
            osdToast.isGMode ? 'border-[#F59E0B]/70' : 'border-[#334155]'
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
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                osdToast.isGMode ? 'bg-[#F59E0B]' : 'bg-[#60A5FA]'
              }`}
            />
            <span className="text-xs font-semibold tracking-wide text-[#F8FAFC]">
              {osdToast.title}
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-[#94A3B8]">{osdToast.detail}</p>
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

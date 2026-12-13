import { useState } from 'react';
import { Flame, Layers, Pause, Play, RotateCcw, Square, ArrowRight, AppWindow, Keyboard } from 'lucide-react';
import {
  AppRule,
  DELL_G15_5511_HARDWARE,
  FAILSAFE_CPU_TEMP_C,
  FAILSAFE_GPU_TEMP_C,
  getWmiHexForPreset,
  PRESET_CATALOG,
  PRESET_ORDER,
  ThermalPreset,
  ThermalSnapshot,
  TransitionEvent,
  WatcherSettings,
} from '../types';
import {
  estimateFootprint,
  formatRpm,
  formatTrayTooltip,
  getWindowsPowerModeLabel,
  PresetResolution,
} from '../utils/presetEngine';
import {
  buildSparklinePaths,
  computeThermalGauge,
  getAppMonogram,
  PRESET_ACCENTS,
} from '../utils/presetVisuals';
import { PresetLabel } from './PresetLabel';

interface OverviewViewProps {
  rules: AppRule[];
  settings: WatcherSettings;
  runningExecutables: string[];
  onBattery: boolean;
  manualOverride: ThermalPreset | null;
  autoSwitchPaused: boolean;
  inLaunchGrace: boolean;
  launchGraceRemaining: number;
  cooldownRemaining: number;
  pendingExitPreset: ThermalPreset | null;
  displayedPreset: ThermalPreset;
  sensors: ThermalSnapshot;
  thermalHistory: { cpu: number[]; gpu: number[] };
  resolution: PresetResolution;
  transitions: TransitionEvent[];
  overlayOpen: boolean;
  simulatedHeatLoad: boolean;
  tempBoostActive: boolean;
  tempBoostPendingSeconds: number;
  tempBoostCooldownSeconds: number;
  onToggleSimulatedHeat: () => void;
  onToggleOverlay: () => void;
  onToggleGModeKey: () => void;
  onToggleAutoSwitchPaused: () => void;
  onToggleProcess: (executable: string) => void;
  onStopAllProcesses: () => void;
  onSetOnBattery: (value: boolean) => void;
  onSelectManualProfile: (preset: ThermalPreset | null) => void;
  onSkipLaunchGrace: () => void;
  onSkipCooldown: () => void;
  onClearTransitions: () => void;
  onNavigate: (tab: 'overview' | 'apps' | 'settings' | 'export') => void;
}

export function OverviewView({
  rules,
  settings,
  runningExecutables,
  onBattery,
  manualOverride,
  autoSwitchPaused,
  inLaunchGrace,
  launchGraceRemaining,
  cooldownRemaining,
  pendingExitPreset,
  displayedPreset,
  sensors,
  thermalHistory,
  resolution,
  transitions,
  overlayOpen,
  simulatedHeatLoad,
  tempBoostActive,
  tempBoostPendingSeconds,
  tempBoostCooldownSeconds,
  onToggleSimulatedHeat,
  onToggleOverlay,
  onToggleGModeKey,
  onToggleAutoSwitchPaused,
  onToggleProcess,
  onStopAllProcesses,
  onSetOnBattery,
  onSelectManualProfile,
  onSkipLaunchGrace,
  onSkipCooldown,
  onClearTransitions,
  onNavigate,
}: OverviewViewProps) {
  const [trayHoverVisible, setTrayHoverVisible] = useState(false);
  const enabledRules = rules.filter((r) => r.enabled);
  const footprint = estimateFootprint(settings);
  const runningSet = new Set(runningExecutables.map((e) => e.toLowerCase()));
  const trayTooltipText = formatTrayTooltip(displayedPreset, sensors);
  const cooldownTarget = pendingExitPreset ?? settings.idlePreset;
  const gModeButtonLabel =
    settings.gModeKeyBinding === 'Dell-GKey'
      ? 'Dell G-Key'
      : `${settings.gModeKeyBinding} G-Mode`;

  const getExitDisplayLabel = (rule: AppRule): string => {
    if (!settings.autoRevertOnExit || rule.exitPreset === 'keep') {
      return 'Keep';
    }
    const target = rule.exitPreset === 'default' ? settings.idlePreset : rule.exitPreset;
    return PRESET_CATALOG[target].label;
  };

  const activeAccent = PRESET_ACCENTS[displayedPreset];
  const cpuWarnC = settings.tempAutoBoostEnabled ? settings.tempAutoBoostCpuC : 78;
  const gpuWarnC = settings.tempAutoBoostEnabled ? settings.tempAutoBoostGpuC : 70;
  const cpuGauge = computeThermalGauge(sensors.cpuTempC, cpuWarnC, FAILSAFE_CPU_TEMP_C - 5);
  const gpuGauge = computeThermalGauge(sensors.gpuTempC, gpuWarnC, FAILSAFE_GPU_TEMP_C - 4);
  const cpuSpark = buildSparklinePaths(thermalHistory.cpu, 72, 24, 30, 100);
  const gpuSpark = buildSparklinePaths(thermalHistory.gpu, 72, 24, 30, 95);

  return (
    <div className="space-y-6">
      {/* Top 4-column Dark Thermal & Exact Fan RPM Summary Strip */}
      <section
        aria-label="Dell G15 5511 live thermal overview"
        className="overflow-hidden rounded-lg border border-[#1F2937] bg-[#121826] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
      >
        <div className="grid grid-cols-1 divide-y divide-[#1F2937] sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
          <div className="relative overflow-hidden p-5">
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] ${activeAccent.topBarClass}`}
            />
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 top-0 h-16 ${activeAccent.glowClass}`}
            />
            <div className="relative">
              <p className="text-xs font-medium text-[#94A3B8]">Active Profile</p>
              <div className="mt-2" data-testid="active-preset-readout">
                <PresetLabel
                  preset={displayedPreset}
                  wmiTable={settings.wmiTable}
                  showCode
                  size="lg"
                />
              </div>
              <p className="mt-1.5 text-xs text-[#94A3B8]">
                {inLaunchGrace ? (
                  <span className="font-mono tabular-nums text-[#60A5FA]" data-testid="launch-grace-status">
                    Switching to {PRESET_CATALOG[resolution.activePreset].label} in {launchGraceRemaining}s
                  </span>
                ) : tempBoostActive ? (
                  <span className="font-mono tabular-nums text-[#FBBF24]" data-testid="temp-boost-status">
                    {tempBoostCooldownSeconds > 0
                      ? `Temp Boost · Reverting in ${tempBoostCooldownSeconds}s`
                      : 'Temp Auto-Boost active'}
                  </span>
                ) : tempBoostPendingSeconds > 0 ? (
                  <span className="font-mono tabular-nums text-[#FBBF24]" data-testid="temp-boost-status">
                    Temp Auto-Boost in {tempBoostPendingSeconds}s
                  </span>
                ) : cooldownRemaining > 0 ? (
                  <span className="font-mono tabular-nums text-[#FBBF24]">
                    Restoring {PRESET_CATALOG[cooldownTarget].label} in {cooldownRemaining}s
                  </span>
                ) : autoSwitchPaused && !manualOverride ? (
                  <span className="text-[#FBBF24]">Auto-switch paused</span>
                ) : manualOverride ? (
                  'Manual profile · Stock BIOS limits'
                ) : resolution.isAppActive ? (
                  resolution.batteryBlocked
                    ? 'Stepped down on battery'
                    : `${resolution.matchedRules.length} watched ${resolution.matchedRules.length === 1 ? 'app' : 'apps'} running`
                ) : settings.syncWindowsPowerMode ? (
                  `Win Power: ${getWindowsPowerModeLabel(displayedPreset)}`
                ) : (
                  'Windows 11 Installed App · No OC'
                )}
              </p>
            </div>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-[#94A3B8]">CPU · i5-11260H</p>
            <div className="mt-2 flex items-center justify-between gap-2" data-testid="cpu-metrics-readout">
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-2xl font-semibold tracking-tight text-[#F8FAFC] tabular-nums">
                  {sensors.cpuTempC}°C
                </span>
                <span className="font-mono text-sm text-[#94A3B8] tabular-nums whitespace-nowrap">
                  {formatRpm(sensors.cpuFanRpm)}
                </span>
              </div>
              <svg
                width="72"
                height="24"
                viewBox="0 0 72 24"
                aria-hidden="true"
                className="shrink-0 overflow-visible opacity-85"
              >
                {cpuSpark.areaPath && (
                  <path d={cpuSpark.areaPath} fill={cpuGauge.barColorHex} fillOpacity="0.14" />
                )}
                {cpuSpark.linePath && (
                  <path
                    d={cpuSpark.linePath}
                    fill="none"
                    stroke={cpuGauge.strokeColorHex}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            </div>
            <svg
              width="100%"
              height="3"
              aria-hidden="true"
              className="mt-2.5 block rounded-full"
              data-testid="cpu-thermal-bar"
            >
              <rect x="0" y="0" width="100%" height="3" rx="1.5" fill="#1E293B" />
              <rect
                x="0"
                y="0"
                width={`${cpuGauge.percent}%`}
                height="3"
                rx="1.5"
                fill={cpuGauge.barColorHex}
              />
            </svg>
            <p className="mt-1.5 text-xs text-[#94A3B8] whitespace-nowrap">
              CPU temp · Exact BIOS fan RPM
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-[#94A3B8]">GPU · RTX 3050 4 GB</p>
            <div className="mt-2 flex items-center justify-between gap-2" data-testid="gpu-metrics-readout">
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-2xl font-semibold tracking-tight text-[#F8FAFC] tabular-nums">
                  {sensors.gpuTempC}°C
                </span>
                <span className="font-mono text-sm text-[#94A3B8] tabular-nums whitespace-nowrap">
                  {formatRpm(sensors.videoFanRpm)}
                </span>
              </div>
              <svg
                width="72"
                height="24"
                viewBox="0 0 72 24"
                aria-hidden="true"
                className="shrink-0 overflow-visible opacity-85"
              >
                {gpuSpark.areaPath && (
                  <path d={gpuSpark.areaPath} fill={gpuGauge.barColorHex} fillOpacity="0.14" />
                )}
                {gpuSpark.linePath && (
                  <path
                    d={gpuSpark.linePath}
                    fill="none"
                    stroke={gpuGauge.strokeColorHex}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            </div>
            <svg
              width="100%"
              height="3"
              aria-hidden="true"
              className="mt-2.5 block rounded-full"
              data-testid="gpu-thermal-bar"
            >
              <rect x="0" y="0" width="100%" height="3" rx="1.5" fill="#1E293B" />
              <rect
                x="0"
                y="0"
                width={`${gpuGauge.percent}%`}
                height="3"
                rx="1.5"
                fill={gpuGauge.barColorHex}
              />
            </svg>
            <p className="mt-1.5 text-xs text-[#94A3B8] whitespace-nowrap">
              GPU temp · Exact BIOS fan RPM
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-[#94A3B8]">Windows 11 Footprint</p>
            <p className="mt-2 font-mono text-lg font-medium tracking-tight text-[#F8FAFC] tabular-nums">
              {footprint.estimatedRamMb}
            </p>
            <p className="mt-1.5 text-xs text-[#94A3B8] tabular-nums">
              {footprint.estimatedIdleCpu} idle CPU · {footprint.telemetryNote}
            </p>
          </div>
        </div>
      </section>

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section
          aria-labelledby="simulator-heading"
          className="rounded-lg border border-[#1F2937] bg-[#121826] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] lg:col-span-8"
        >
          <div className="flex flex-col gap-3 border-b border-[#1F2937] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="simulator-heading" className="text-base font-semibold text-[#F8FAFC]">
                Profile Switcher & App Trigger Preview
              </h2>
              <p className="mt-0.5 text-sm text-[#94A3B8]">
                Preview your Windows 11 app rules, {gModeButtonLabel} toggle, AC unplug reaction, and edge-tucking overlay before installing.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {settings.tempAutoBoostEnabled && (
                <button
                  type="button"
                  onClick={onToggleSimulatedHeat}
                  aria-pressed={simulatedHeatLoad}
                  data-testid="simulate-heat-button"
                  className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    simulatedHeatLoad
                      ? 'border-[#F59E0B]/60 bg-[#B45309]/25 text-[#FDE68A]'
                      : 'border-[#334155] bg-[#161E2E] text-[#E2E8F0] hover:border-[#475569] hover:text-white'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  {simulatedHeatLoad ? 'Cool Down' : 'Simulate Heat'}
                </button>
              )}
              {settings.enableGModeKey && (
                <button
                  type="button"
                  onClick={onToggleGModeKey}
                  aria-pressed={displayedPreset === 'g_mode'}
                  data-testid="gmode-hotkey-button"
                  className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    displayedPreset === 'g_mode'
                      ? 'border-[#F59E0B]/60 bg-[#B45309]/25 text-[#FDE68A]'
                      : 'border-[#334155] bg-[#161E2E] text-[#E2E8F0] hover:border-[#475569] hover:text-white'
                  }`}
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  {gModeButtonLabel}
                </button>
              )}
              <button
                type="button"
                onClick={onToggleOverlay}
                aria-pressed={overlayOpen}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  overlayOpen
                    ? 'border-[#3B82F6] bg-[#2563EB] text-white'
                    : 'border-[#334155] bg-[#161E2E] text-[#E2E8F0] hover:border-[#475569] hover:text-white'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                {overlayOpen ? 'Close Overlay' : `Overlay (${settings.overlayHotkey})`}
              </button>
              {runningExecutables.length > 0 && (
                <button
                  type="button"
                  onClick={onStopAllProcesses}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#334155] bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Stop All ({runningExecutables.length})
                </button>
              )}
              {inLaunchGrace && (
                <button
                  type="button"
                  onClick={onSkipLaunchGrace}
                  data-testid="skip-launch-grace-button"
                  className="rounded-md border border-[#3B82F6]/50 bg-[#1D4ED8]/25 px-3 py-1.5 text-xs font-medium text-[#BFDBFE] hover:bg-[#2563EB] hover:text-white whitespace-nowrap shrink-0"
                >
                  Apply Now
                </button>
              )}
              {cooldownRemaining > 0 && (
                <button
                  type="button"
                  onClick={onSkipCooldown}
                  className="rounded-md border border-[#334155] bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                >
                  Revert Now
                </button>
              )}
            </div>
          </div>

          {/* Unified 4-Profile Switcher (Quiet, Balanced, Performance, G-Mode) + Power bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1F2937] bg-[#0F1522] px-6 py-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-medium text-[#94A3B8]">Profile</span>
              <div
                role="group"
                aria-label="Thermal profile switcher"
                className="inline-flex flex-wrap rounded-md border border-[#1F2937] bg-[#0B0F17] p-0.5"
              >
                <button
                  type="button"
                  onClick={() => onSelectManualProfile(null)}
                  aria-pressed={manualOverride === null}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    manualOverride === null
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Auto
                </button>
                {PRESET_ORDER.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onSelectManualProfile(preset)}
                    aria-pressed={manualOverride === preset}
                    className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      manualOverride === preset
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {PRESET_CATALOG[preset].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onToggleAutoSwitchPaused}
                aria-pressed={autoSwitchPaused}
                data-testid="pause-autoswitch-button"
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  autoSwitchPaused
                    ? 'border-[#F59E0B]/60 bg-[#B45309]/25 text-[#FDE68A]'
                    : 'border-[#334155] bg-[#0B0F17] text-[#CBD5E1] hover:border-[#475569] hover:text-white'
                }`}
              >
                <Pause className="h-3.5 w-3.5" />
                {autoSwitchPaused ? 'Resume Auto-Switch' : 'Pause Auto-Switch'}
              </button>

              <div className="flex items-center gap-2.5">
                <span className="text-xs font-medium text-[#94A3B8]">Power</span>
                <div
                  role="group"
                  aria-label="Simulated power source"
                  className="inline-flex rounded-md border border-[#1F2937] bg-[#0B0F17] p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => onSetOnBattery(false)}
                    aria-pressed={!onBattery}
                    className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      !onBattery
                        ? 'bg-[#1E293B] text-[#F8FAFC]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    AC
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetOnBattery(true)}
                    aria-pressed={onBattery}
                    className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      onBattery
                        ? 'bg-[#1E293B] text-[#F8FAFC]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Battery
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Live status explanation line */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] px-6 py-3 text-sm text-[#CBD5E1]"
            data-testid="resolution-reason"
          >
            <span>
              {inLaunchGrace
                ? `Launch grace: waiting ${launchGraceRemaining}s before switching to ${PRESET_CATALOG[resolution.activePreset].label} (cancels if app closes early).`
                : tempBoostActive
                  ? tempBoostCooldownSeconds > 0
                    ? `Temp Auto-Boost cooling down: reverting to ${PRESET_CATALOG[resolution.activePreset].label} in ${tempBoostCooldownSeconds}s.`
                    : `Temp Auto-Boost active: sustained heat above ${settings.tempAutoBoostCpuC}°C CPU / ${settings.tempAutoBoostGpuC}°C GPU boosted to ${PRESET_CATALOG[settings.tempAutoBoostPreset].label}.`
                  : tempBoostPendingSeconds > 0
                    ? `Sustained heat detected (${sensors.cpuTempC}°C CPU / ${sensors.gpuTempC}°C GPU): boosting to ${PRESET_CATALOG[settings.tempAutoBoostPreset].label} in ${tempBoostPendingSeconds}s.`
                    : cooldownRemaining > 0
                      ? `All watched apps closed. Holding ${PRESET_CATALOG[displayedPreset].label} for ${cooldownRemaining}s before switching to ${PRESET_CATALOG[cooldownTarget].label}.`
                      : resolution.reason}
            </span>
            <span className="font-mono text-xs text-[#64748B] tabular-nums">
              BIOS ACPI: {getWmiHexForPreset(displayedPreset, settings.wmiTable)}
              {settings.syncWindowsPowerMode
                ? ` · Win Power: ${getWindowsPowerModeLabel(displayedPreset)}`
                : ''}
              {settings.biosFailSafeGuard ? ` · Fail-Safe ${FAILSAFE_CPU_TEMP_C}°C/${FAILSAFE_GPU_TEMP_C}°C` : ''}
              {settings.tempAutoBoostEnabled
                ? ` · Temp Boost ${settings.tempAutoBoostCpuC}°C/${settings.tempAutoBoostGpuC}°C → ${PRESET_CATALOG[settings.tempAutoBoostPreset].label}`
                : ''}
            </span>
          </div>

          {/* Watched apps dry-run table */}
          {enabledRules.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-[#F8FAFC]">No active app rules</p>
              <p className="mt-1 text-sm text-[#94A3B8]">
                Add any Windows 11 app or game executable in App Rules to auto-switch on launch and return on exit.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('apps')}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8]"
              >
                Open App Rules
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#1F2937] text-xs font-medium text-[#94A3B8]">
                    <th className="py-3 pl-6 pr-3 font-medium">App / Game</th>
                    <th className="px-3 py-3 font-medium">Executable</th>
                    <th className="px-3 py-3 font-medium">Launch → Exit</th>
                    <th className="py-3 pl-3 pr-6 text-right font-medium">Test</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2234]">
                  {enabledRules.map((rule) => {
                    const isRunning = runningSet.has(rule.executable.toLowerCase());
                    return (
                      <tr
                        key={rule.id}
                        className={`transition-colors ${
                          isRunning ? 'bg-[#1D4ED8]/15' : 'hover:bg-[#161E2E]'
                        }`}
                      >
                        <td className="py-3 pl-6 pr-3 font-medium text-[#F1F5F9]">
                          <div className="flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#263246] bg-[#161E2E] font-mono text-[11px] font-semibold text-[#94A3B8]"
                            >
                              {getAppMonogram(rule.name, rule.executable)}
                            </span>
                            <span>
                              {rule.name}
                              {isRunning && (
                                <span className="ml-2 text-xs font-normal text-[#60A5FA]">
                                  · Running
                                </span>
                              )}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono text-xs text-[#94A3B8]">
                          {rule.executable}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1.5 text-xs">
                            <PresetLabel preset={rule.targetPreset} />
                            <span aria-hidden="true" className="text-[#475569]">→</span>
                            <span className="text-[#94A3B8]">{getExitDisplayLabel(rule)}</span>
                          </div>
                        </td>
                        <td className="py-3 pl-3 pr-6 text-right">
                          <button
                            type="button"
                            onClick={() => onToggleProcess(rule.executable)}
                            aria-label={
                              isRunning
                                ? `Stop simulated ${rule.name}`
                                : `Simulate launch for ${rule.name}`
                            }
                            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              isRunning
                                ? 'border-[#475569] bg-[#1E293B] text-[#F8FAFC] hover:bg-[#334155]'
                                : 'border-[#3B82F6]/35 bg-[#1D4ED8]/15 text-[#93C5FD] hover:bg-[#2563EB] hover:text-white'
                            }`}
                          >
                            {isRunning ? (
                              <>
                                <Square className="h-3 w-3" />
                                Stop
                              </>
                            ) : (
                              <>
                                <Play className="h-3 w-3" />
                                Simulate Launch
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right column: System Tray Hover Preview + Switch Log + Installed Windows 11 Boundary */}
        <div className="space-y-6 lg:col-span-4">
          {/* Interactive Minimized System Tray Hover Preview */}
          <section className="rounded-lg border border-[#1F2937] bg-[#121826] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                Minimized System Tray Hover
              </h2>
              <span className="text-xs text-[#64748B]">Temps & profile only</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#94A3B8]">
              Hovering the Windows 11 tray icon shows only the current profile and CPU/GPU temps. Right-click also includes Quick-Add for running apps.
            </p>

            <div className="relative mt-4 flex items-center justify-between rounded-md border border-[#1F2937] bg-[#0B0F17] px-3.5 py-2.5">
              <span className="text-xs text-[#64748B]">Windows 11 Tray</span>
              <button
                type="button"
                onMouseEnter={() => setTrayHoverVisible(true)}
                onMouseLeave={() => setTrayHoverVisible(false)}
                onFocus={() => setTrayHoverVisible(true)}
                onBlur={() => setTrayHoverVisible(false)}
                onClick={() => setTrayHoverVisible((v) => !v)}
                aria-label="Preview minimized system tray hover tooltip"
                className="inline-flex items-center gap-1.5 rounded border border-[#334155] bg-[#161E2E] px-2.5 py-1 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#3B82F6] hover:text-white"
              >
                <AppWindow className="h-3.5 w-3.5 text-[#60A5FA]" />
                Tray Icon
              </button>

              {trayHoverVisible && (
                <div
                  role="tooltip"
                  data-testid="tray-hover-tooltip"
                  className="absolute bottom-full right-0 z-20 mb-2 rounded-md border border-[#334155] bg-[#0E131E] px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre text-[#F8FAFC] shadow-lg"
                >
                  {trayTooltipText}
                </div>
              )}
            </div>

            <div
              data-testid="tray-tooltip-preview-text"
              className="mt-3 rounded border border-[#1F2937] bg-[#0F1522] px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre text-[#CBD5E1] tabular-nums"
            >
              {trayTooltipText}
            </div>
          </section>

          {/* Local Switch Log */}
          <section
            aria-labelledby="transitions-heading"
            className="rounded-lg border border-[#1F2937] bg-[#121826] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
          >
            <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-4">
              <h2 id="transitions-heading" className="text-sm font-semibold text-[#F8FAFC]">
                Switch Log
              </h2>
              {transitions.length > 0 && (
                <button
                  type="button"
                  onClick={onClearTransitions}
                  className="text-xs font-medium text-[#94A3B8] transition-colors hover:text-[#F8FAFC]"
                >
                  Clear
                </button>
              )}
            </div>

            {transitions.length === 0 ? (
              <div className="px-5 py-6 text-sm text-[#94A3B8]">
                Press {gModeButtonLabel} for G-Mode, open the {settings.overlayHotkey} edge-tuck overlay, or simulate an app launch to test.
              </div>
            ) : (
              <ol className="divide-y divide-[#1A2234]" data-testid="transition-log">
                {transitions.slice(0, 5).map((evt) => (
                  <li key={evt.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#F1F5F9]">
                        {PRESET_CATALOG[evt.previousPreset].label} →{' '}
                        {PRESET_CATALOG[evt.nextPreset].label}
                      </span>
                      <span className="font-mono text-[#64748B] tabular-nums">
                        {evt.timestamp}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#94A3B8]">{evt.reason}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Installed Windows 11 App Boundary */}
          <section className="rounded-lg border border-[#1F2937] bg-[#121826] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">
              Hardened Windows 11 App · BIOS-Safe
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
              Installs natively to ACL-locked <span className="font-mono text-[#CBD5E1]">Program Files\ThermSwitch</span> on your {DELL_G15_5511_HARDWARE.model} with single-instance lock, System32-only DLL search, zero kernel drivers (anti-cheat safe), exact BIOS fan RPM, and fail-safe guard above {FAILSAFE_CPU_TEMP_C}°C CPU / {FAILSAFE_GPU_TEMP_C}°C GPU.
            </p>
            <div className="mt-3.5 flex items-center gap-3 text-xs font-medium">
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="text-[#60A5FA] hover:underline"
              >
                Watcher Settings
              </button>
              <span aria-hidden="true" className="text-[#334155]">·</span>
              <button
                type="button"
                onClick={() => onNavigate('export')}
                className="text-[#60A5FA] hover:underline"
              >
                Install on Windows 11
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

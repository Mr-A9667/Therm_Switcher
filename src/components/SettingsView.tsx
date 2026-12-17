import { useEffect, useState } from 'react';
import {
  DELL_G15_5511_HARDWARE,
  DellWmiTable,
  DetectionMode,
  EXIT_RETURN_PRESETS,
  FAILSAFE_CPU_TEMP_C,
  FAILSAFE_GPU_TEMP_C,
  getWmiHexForPreset,
  GMODE_KEY_OPTIONS,
  LOCK_QUIET_CPU_MAX_C,
  LOCK_QUIET_GPU_MAX_C,
  LOCK_QUIET_WAKE_CPU_C,
  LOCK_QUIET_WAKE_GPU_C,
  OVERLAY_AUTOTUCK_OPTIONS,
  OVERLAY_CORNER_OPTIONS,
  OVERLAY_HOTKEY_OPTIONS,
  OverlayCorner,
  PRESET_CATALOG,
  PRESET_ORDER,
  TEMP_AUTOBOOST_COOLDOWN_SECONDS,
  TEMP_AUTOBOOST_CPU_HYSTERESIS_C,
  TEMP_AUTOBOOST_GPU_HYSTERESIS_C,
  TempAutoBoostPreset,
  ThermalPreset,
  ThermalSnapshot,
  WatcherSettings,
} from '../types';
import {
  describeDetectedKeyEvent,
  formatKeyboardEventToHotkey,
  formatWin32VkHex,
  parseHotkey,
} from '../utils/hotkeyParser';
import { buildBiosHealthCheckReport } from '../utils/presetEngine';

interface SettingsViewProps {
  settings: WatcherSettings;
  activePreset: ThermalPreset;
  sensors: ThermalSnapshot;
  overlayOpen: boolean;
  onPreviewOsd: () => void;
  onToggleOverlay: () => void;
  onUpdateSettings: (patch: Partial<WatcherSettings>) => void;
  onResetDefaults: () => void;
}

const WMI_TABLE_OPTIONS: Array<{
  id: DellWmiTable;
  title: string;
  codes: string;
  detail: string;
}> = [
  {
    id: 'ustt',
    title: 'USTT BIOS Table (Recommended for Dell G15 5511)',
    codes: 'Quiet 0xA3 · Balanced 0xA0 · Performance 0xA4 · G-Mode 0xAB',
    detail: 'Standard firmware thermal table built into updated Dell G15 5511 BIOS releases.',
  },
  {
    id: 'legacy',
    title: 'Legacy ACPI Table (Fallback)',
    codes: 'Quiet 0x96 · Balanced 0x97 · Performance 0x99 · G-Mode 0xAB',
    detail: 'Use if your G15 5511 BIOS revision expects legacy firmware hex codes.',
  },
];

const DETECTION_OPTIONS: Array<{
  id: DetectionMode;
  title: string;
  detail: string;
  footprint: string;
}> = [
  {
    id: 'wmi-events',
    title: 'Event-Driven WMI Process Trace',
    detail: 'Sleeps at 0% CPU until Windows 11 emits a process start or exit event.',
    footprint: '8–11 MB RAM · 0.0% idle CPU · Elevated install task',
  },
  {
    id: 'polling',
    title: 'Low-Impact Interval Polling',
    detail: 'Checks running executable names on a calm timer if WMI trace events are restricted.',
    footprint: '9–12 MB RAM · < 0.1% CPU at 5s interval',
  },
];

export function SettingsView({
  settings,
  activePreset,
  sensors,
  overlayOpen,
  onPreviewOsd,
  onToggleOverlay,
  onUpdateSettings,
  onResetDefaults,
}: SettingsViewProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [recordingTarget, setRecordingTarget] = useState<'overlay' | 'gmode' | null>(null);
  const [hotkeyMessage, setHotkeyMessage] = useState<string | null>(null);
  const [gModeDetectorMessage, setGModeDetectorMessage] = useState<string | null>(null);
  const [biosHealthSummary, setBiosHealthSummary] = useState<string | null>(null);

  const recordingOverlayKey = recordingTarget === 'overlay';
  const recordingGModeKey = recordingTarget === 'gmode';

  useEffect(() => {
    if (!recordingTarget) {
      delete document.body.dataset.recordingHotkey;
      return;
    }

    document.body.dataset.recordingHotkey = '1';
    const handleCapture = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        setRecordingTarget(null);
        return;
      }

      if (event.key === 'Control' || event.key === 'Alt' || event.key === 'Shift' || event.key === 'Meta') {
        return;
      }

      if (recordingTarget === 'overlay') {
        const formatted = formatKeyboardEventToHotkey(event, { requireModifier: true });
        if (!formatted) {
          setHotkeyMessage('Use Alt, Ctrl, or an F1–F12 key (e.g. Alt+G, Ctrl+Shift+G, Alt+O).');
          return;
        }
        onUpdateSettings({ overlayHotkey: formatted });
        setRecordingTarget(null);
        setHotkeyMessage(`Active hotkey updated to ${formatted}`);
        return;
      }

      const detected = describeDetectedKeyEvent(event);
      const formattedG = formatKeyboardEventToHotkey(event, { requireModifier: false });
      if (!formattedG) {
        setGModeDetectorMessage(
          `Detected: ${detected.label} (${detected.code} · VK ${detected.vkHex}) — use F1–F24 or Alt/Ctrl+Key for a safe G-Mode shortcut.`
        );
        return;
      }
      const parsed = parseHotkey(formattedG, { requireModifier: false });
      const vkHex = parsed ? formatWin32VkHex(parsed.win32Vk) : detected.vkHex;
      onUpdateSettings({ gModeKeyBinding: formattedG });
      setRecordingTarget(null);
      setGModeDetectorMessage(
        `Detected: ${formattedG} (VK ${vkHex}${detected.isDellGKeyCandidate ? ' · Dell G-Key match' : ''}) · Direct hotkey + Dell ACPI G-Key active`
      );
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => {
      delete document.body.dataset.recordingHotkey;
      window.removeEventListener('keydown', handleCapture, true);
    };
  }, [recordingTarget, onUpdateSettings]);

  const handleRunBiosHealthCheck = () => {
    const report = buildBiosHealthCheckReport(settings, activePreset, sensors);
    setBiosHealthSummary(`${report.summaryLine} · ${report.wmiMethodsLine} · ${report.securityLine}`);
  };

  return (
    <div className="space-y-6">
      {/* Dell G15 5511 Profiles & Auto-Return on Exit */}
      <section className="rounded-lg border border-[#1F2937] bg-[#121826]">
        <div className="border-b border-[#1F2937] px-6 py-4">
          <h2 className="text-base font-semibold text-[#F8FAFC]">
            {DELL_G15_5511_HARDWARE.model} ({DELL_G15_5511_HARDWARE.os}) Profiles & BIOS Table
          </h2>
          <p className="mt-0.5 text-sm text-[#94A3B8]">
            {DELL_G15_5511_HARDWARE.cpu} · {DELL_G15_5511_HARDWARE.ram} · {DELL_G15_5511_HARDWARE.gpu} · Exact BIOS Fan RPM
          </p>
        </div>

        <div className="space-y-6 p-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                id="auto-revert-exit-checkbox"
                type="checkbox"
                checked={settings.autoRevertOnExit}
                onChange={(e) => onUpdateSettings({ autoRevertOnExit: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  Auto-switch back when a watched app exits
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Returns to Balanced or Quiet (or each app&apos;s On Exit profile) once watched apps close.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                id="auto-detect-bios-checkbox"
                type="checkbox"
                checked={settings.autoDetectBiosTable}
                onChange={(e) => onUpdateSettings({ autoDetectBiosTable: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  Startup BIOS ACPI table self-check
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Verifies USTT codes on startup and falls back cleanly to Legacy codes if needed—zero BIOS writes.
                </span>
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <label htmlFor="idle-preset-select" className="block text-sm font-medium text-[#E2E8F0]">
                Default Return Profile on Exit
              </label>
              <select
                id="idle-preset-select"
                value={settings.idlePreset}
                disabled={!settings.autoRevertOnExit}
                onChange={(e) => onUpdateSettings({ idlePreset: e.target.value as ThermalPreset })}
                className="mt-2 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#3B82F6] focus:outline-none disabled:opacity-50"
              >
                {EXIT_RETURN_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {PRESET_CATALOG[preset].label} ({getWmiHexForPreset(preset, settings.wmiTable)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="default-app-preset-select" className="block text-sm font-medium text-[#E2E8F0]">
                Default Launch Profile for New Apps
              </label>
              <select
                id="default-app-preset-select"
                value={settings.defaultAppPreset}
                onChange={(e) =>
                  onUpdateSettings({ defaultAppPreset: e.target.value as ThermalPreset })
                }
                className="mt-2 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#3B82F6] focus:outline-none"
              >
                {PRESET_ORDER.map((preset) => (
                  <option key={preset} value={preset}>
                    {PRESET_CATALOG[preset].label} ({getWmiHexForPreset(preset, settings.wmiTable)})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div
          className="grid grid-cols-1 divide-y divide-[#1A2234] border-t border-[#1F2937] md:grid-cols-2 md:divide-x md:divide-y-0"
          role="radiogroup"
          aria-label="Dell G15 5511 BIOS thermal table"
        >
          {WMI_TABLE_OPTIONS.map((opt) => {
            const selected = settings.wmiTable === opt.id;
            return (
              <label
                key={opt.id}
                className={`flex cursor-pointer items-start gap-3.5 p-5 ${
                  selected ? 'bg-[#1D4ED8]/15' : 'bg-[#121826] hover:bg-[#161E2E]'
                }`}
              >
                <input
                  type="radio"
                  name="wmi-table"
                  value={opt.id}
                  checked={selected}
                  onChange={() => onUpdateSettings({ wmiTable: opt.id })}
                  className="mt-1 h-4 w-4 accent-[#3B82F6]"
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#F8FAFC]">{opt.title}</div>
                  <p className="mt-1 font-mono text-xs text-[#CBD5E1]">{opt.codes}</p>
                  <p className="mt-1 text-xs text-[#94A3B8]">{opt.detail}</p>
                </div>
              </label>
            );
          })}
        </div>

        {/* One-Click Read-Only BIOS / G-Mode Health Check */}
        <div className="flex flex-col gap-3 border-t border-[#1F2937] bg-[#0F1522] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#F8FAFC]">
              One-Click BIOS &amp; G-Mode Health Check
            </p>
            <p
              data-testid="bios-health-check-result"
              className={`mt-0.5 text-xs ${
                biosHealthSummary ? 'font-mono text-[#4ADE80]' : 'text-[#94A3B8]'
              }`}
            >
              {biosHealthSummary ??
                'Runs a read-only check on Dell G15 5511 WMI thermal sensors, SetGMode/GetGMode, and active BIOS table.'}
            </p>
          </div>
          <button
            type="button"
            data-testid="bios-health-check-btn"
            onClick={handleRunBiosHealthCheck}
            className="rounded-md border border-[#334155] bg-[#161E2E] px-3.5 py-2 text-xs font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] whitespace-nowrap shrink-0"
          >
            Run BIOS / G-Mode Health Check
          </button>
        </div>
      </section>

      {/* Edge-Tucking Overlay, F9 G-Mode Key & Windows 11 Installation Options */}
      <section className="rounded-lg border border-[#1F2937] bg-[#121826]">
        <div className="border-b border-[#1F2937] px-6 py-4">
          <h2 className="text-base font-semibold text-[#F8FAFC]">
            Focus-Free Edge-Tuck Overlay, Dell G-Key &amp; Tray Integration
          </h2>
          <p className="mt-0.5 text-sm text-[#94A3B8]">
            Uses <span className="font-mono text-xs text-[#CBD5E1]">WS_EX_NOACTIVATE</span> so clicking never minimizes games. Tucks cleanly into the screen edge when unpinned, or stays open when pinned.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
          <div className="space-y-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                id="enable-gmode-key-checkbox"
                type="checkbox"
                checked={settings.enableGModeKey}
                onChange={(e) => onUpdateSettings({ enableGModeKey: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  Enable Dell G15 G-Mode trigger (G-Key / F9)
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Press once for G-Mode (0xAB); press again to restore your previous profile.
                </span>
              </span>
            </label>

            <div>
              <span className="block text-sm font-medium text-[#E2E8F0]">
                G-Mode Hotkey (Live Picker + Key Detector)
              </span>
              <div className="mt-2 flex items-center gap-2">
                <div
                  data-testid="gmode-hotkey-display"
                  className={`flex-1 rounded-md border px-3 py-2 font-mono text-sm ${
                    recordingGModeKey
                      ? 'border-[#F59E0B] bg-[#B45309]/20 text-[#FCD34D]'
                      : 'border-[#334155] bg-[#0B0F17] text-[#F8FAFC]'
                  } ${!settings.enableGModeKey ? 'opacity-50' : ''}`}
                >
                  {recordingGModeKey
                    ? 'Press F9, G-Key, or combo… (Esc to cancel)'
                    : settings.gModeKeyBinding}
                </div>
                <button
                  type="button"
                  data-testid="record-gmode-hotkey"
                  disabled={!settings.enableGModeKey}
                  onClick={() => {
                    setGModeDetectorMessage(null);
                    setRecordingTarget((prev) => (prev === 'gmode' ? null : 'gmode'));
                  }}
                  className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                    recordingGModeKey
                      ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                      : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                  }`}
                >
                  {recordingGModeKey ? 'Cancel' : 'Record G-Key'}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {GMODE_KEY_OPTIONS.map((keyOpt) => {
                  const selected = settings.gModeKeyBinding === keyOpt.id;
                  return (
                    <button
                      key={keyOpt.id}
                      type="button"
                      disabled={!settings.enableGModeKey}
                      onClick={() => {
                        setRecordingTarget(null);
                        onUpdateSettings({ gModeKeyBinding: keyOpt.id });
                        setGModeDetectorMessage(
                          keyOpt.id === 'Dell-GKey'
                            ? 'Listening for Dell ACPI G-Key + F17 hardware events only'
                            : `Active G-Mode key set to ${keyOpt.id} (+ Dell ACPI G-Key)`
                        );
                      }}
                      className={`rounded border px-2.5 py-1 font-mono text-xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                        selected
                          ? 'border-[#F59E0B] bg-[#B45309]/25 text-[#FCD34D]'
                          : 'border-[#334155] bg-[#0B0F17] text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {keyOpt.id}
                    </button>
                  );
                })}
              </div>
              <p
                data-testid="gmode-key-detector"
                className={`mt-1.5 text-xs ${
                  gModeDetectorMessage ? 'font-mono text-[#FCD34D]' : 'text-[#94A3B8]'
                }`}
              >
                {gModeDetectorMessage ??
                  'Triggers Dell BIOS SetGMode(1/0) + 0xAB. Also listens for F17 (Fn-Lock) and Dell ACPI G-Key events.'}
              </p>
            </div>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                id="gmode-osd-toast-checkbox"
                type="checkbox"
                checked={settings.showGModeOsdToast}
                onChange={(e) => onUpdateSettings({ showGModeOsdToast: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  1.5-second focus-free G-Mode OSD edge toast
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Briefly confirms G-Mode ON/OFF at the overlay corner without opening the full HUD or stealing game focus.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 pt-1">
              <input
                id="tray-quick-add-checkbox"
                type="checkbox"
                checked={settings.trayQuickAddRunningApps}
                onChange={(e) =>
                  onUpdateSettings({ trayQuickAddRunningApps: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  &ldquo;Add Running App&rdquo; right from the Windows 11 tray menu
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Lists currently open apps in the tray menu and saves them straight into <span className="font-mono text-[#CBD5E1]">apps.json</span>.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                id="auto-start-login-checkbox"
                type="checkbox"
                checked={settings.autoStartAtLogin}
                onChange={(e) =>
                  onUpdateSettings({ autoStartAtLogin: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  Silent auto-start at Windows 11 login (no UAC prompt)
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Sets the default startup checkbox for a new installation. Upgrades remember the previous choice.
                </span>
              </span>
            </label>
          </div>

          <div className="space-y-4">
            <div>
              <span className="block text-sm font-medium text-[#E2E8F0]">
                In-Game Overlay Hotkey (Live Picker)
              </span>
              <div className="mt-2 flex items-center gap-2">
                <div
                  data-testid="overlay-hotkey-display"
                  className={`flex-1 rounded-md border px-3 py-2 font-mono text-sm ${
                    recordingOverlayKey
                      ? 'border-[#3B82F6] bg-[#1D4ED8]/15 text-[#93C5FD]'
                      : 'border-[#334155] bg-[#0B0F17] text-[#F8FAFC]'
                  }`}
                >
                  {recordingOverlayKey ? 'Press key combo… (Esc to cancel)' : settings.overlayHotkey}
                </div>
                <button
                  type="button"
                  data-testid="record-overlay-hotkey"
                  onClick={() => {
                    setHotkeyMessage(null);
                    setRecordingTarget((prev) => (prev === 'overlay' ? null : 'overlay'));
                  }}
                  className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    recordingOverlayKey
                      ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                      : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                  }`}
                >
                  {recordingOverlayKey ? 'Cancel' : 'Record Hotkey'}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {OVERLAY_HOTKEY_OPTIONS.map((hk) => {
                  const selected = settings.overlayHotkey === hk;
                  return (
                    <button
                      key={hk}
                      type="button"
                      onClick={() => {
                        setRecordingTarget(null);
                        setHotkeyMessage(null);
                        onUpdateSettings({ overlayHotkey: hk });
                      }}
                      className={`rounded border px-2.5 py-1 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                        selected
                          ? 'border-[#3B82F6] bg-[#1D4ED8]/20 text-[#93C5FD]'
                          : 'border-[#334155] bg-[#0B0F17] text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {hk}
                    </button>
                  );
                })}
              </div>
              {hotkeyMessage && (
                <p className="mt-1.5 text-xs text-[#93C5FD]" data-testid="hotkey-status-message">
                  {hotkeyMessage}
                </p>
              )}
              <p className="mt-1.5 text-xs text-[#94A3B8]">
                Rebinds immediately in both the preview and the installed Windows 11 Settings tab—no reinstall needed.
              </p>
            </div>

            <div>
              <label htmlFor="overlay-corner-select" className="block text-sm font-medium text-[#E2E8F0]">
                Overlay Corner & Edge-Tuck Side
              </label>
              <select
                id="overlay-corner-select"
                value={settings.overlayCorner}
                onChange={(e) =>
                  onUpdateSettings({ overlayCorner: e.target.value as OverlayCorner })
                }
                className="mt-2 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#3B82F6] focus:outline-none"
              >
                {OVERLAY_CORNER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="overlay-autotuck-select" className="block text-sm font-medium text-[#E2E8F0]">
                Auto-Tuck to Screen Edge (When Unpinned)
              </label>
              <select
                id="overlay-autotuck-select"
                value={settings.overlayAutoTuckSeconds}
                onChange={(e) =>
                  onUpdateSettings({ overlayAutoTuckSeconds: Number(e.target.value) })
                }
                className="mt-2 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#3B82F6] focus:outline-none"
              >
                {OVERLAY_AUTOTUCK_OPTIONS.map((opt) => (
                  <option key={opt.seconds} value={opt.seconds}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-[#94A3B8]">
                Tucks into a compact temp tab on the screen edge while you play. Click Pin to keep it open continuously, or press Alt+1–4 while expanded to switch profiles.
              </p>
            </div>
          </div>
        </div>

        {/* Live OSD Capsule & Overlay Corner Preview Bar */}
        <div className="flex flex-col gap-3 border-t border-[#1F2937] bg-[#0F1522] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#F8FAFC]">
              Preview OSD Capsule &amp; Overlay Corner
            </p>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Test the animated 1.5s OSD capsule or edge-tucking HUD live at{' '}
              <span className="font-mono text-[#CBD5E1]">
                {OVERLAY_CORNER_OPTIONS.find((opt) => opt.id === settings.overlayCorner)?.label ??
                  settings.overlayCorner}
              </span>
              .
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="settings-preview-osd-btn"
              onClick={onPreviewOsd}
              className="rounded-md bg-[#2563EB] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap"
            >
              Preview OSD Toast
            </button>
            <button
              type="button"
              data-testid="settings-toggle-overlay-btn"
              onClick={onToggleOverlay}
              className="rounded-md border border-[#334155] bg-[#161E2E] px-3.5 py-2 text-xs font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] whitespace-nowrap"
            >
              {overlayOpen ? 'Close Overlay' : 'Preview Overlay'}
            </button>
          </div>
        </div>
      </section>

      {/* Optional Temperature-Triggered Stock BIOS Preset Auto-Boost */}
      <section className="rounded-lg border border-[#1F2937] bg-[#121826]">
        <div className="border-b border-[#1F2937] px-6 py-4">
          <h2 className="text-base font-semibold text-[#F8FAFC]">
            Optional Temperature-Triggered Preset Auto-Boost
          </h2>
          <p className="mt-0.5 text-sm text-[#94A3B8]">
            For unlisted heavy apps or games on AC power—uses only Dell&apos;s stock BIOS presets with hysteresis cool-down and zero custom fan curves.
          </p>
        </div>

        <div className="p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                id="temp-autoboost-checkbox"
                type="checkbox"
                checked={settings.tempAutoBoostEnabled}
                onChange={(e) =>
                  onUpdateSettings({ tempAutoBoostEnabled: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  Enable temperature-triggered preset auto-boost (AC only)
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Switches to the selected stock Dell BIOS preset when sustained load stays hot, and reverts automatically after cooling below CPU {Math.max(40, settings.tempAutoBoostCpuC - TEMP_AUTOBOOST_CPU_HYSTERESIS_C)}°C &amp; GPU {Math.max(40, settings.tempAutoBoostGpuC - TEMP_AUTOBOOST_GPU_HYSTERESIS_C)}°C for {TEMP_AUTOBOOST_COOLDOWN_SECONDS}s.
                </span>
              </span>
            </label>

            <div className="w-full shrink-0 md:w-56">
              <label htmlFor="temp-autoboost-preset-select" className="block text-xs font-medium text-[#94A3B8]">
                Boost Target Preset
              </label>
              <select
                id="temp-autoboost-preset-select"
                value={settings.tempAutoBoostPreset}
                disabled={!settings.tempAutoBoostEnabled}
                onChange={(e) =>
                  onUpdateSettings({ tempAutoBoostPreset: e.target.value as TempAutoBoostPreset })
                }
                className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#3B82F6] focus:outline-none disabled:opacity-50"
              >
                <option value="performance">
                  Performance ({getWmiHexForPreset('performance', settings.wmiTable)})
                </option>
                <option value="g_mode">
                  G-Mode ({getWmiHexForPreset('g_mode', settings.wmiTable)})
                </option>
              </select>
            </div>
          </div>

          <div className={`mt-6 grid grid-cols-1 gap-6 md:grid-cols-3 ${!settings.tempAutoBoostEnabled ? 'opacity-50' : ''}`}>
            <div>
              <div className="flex items-center justify-between gap-2 text-sm">
                <label htmlFor="temp-autoboost-cpu" className="font-medium text-[#E2E8F0] whitespace-nowrap">
                  CPU Trigger Temp
                </label>
                <span className="font-mono text-xs text-[#CBD5E1] tabular-nums" data-testid="temp-autoboost-cpu-value">
                  {settings.tempAutoBoostCpuC}°C
                </span>
              </div>
              <input
                id="temp-autoboost-cpu"
                type="range"
                min={70}
                max={95}
                step={1}
                disabled={!settings.tempAutoBoostEnabled}
                value={settings.tempAutoBoostCpuC}
                onChange={(e) =>
                  onUpdateSettings({ tempAutoBoostCpuC: Number(e.target.value) })
                }
                className="mt-2 w-full accent-[#3B82F6]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 text-sm">
                <label htmlFor="temp-autoboost-gpu" className="font-medium text-[#E2E8F0] whitespace-nowrap">
                  GPU Trigger Temp
                </label>
                <span className="font-mono text-xs text-[#CBD5E1] tabular-nums" data-testid="temp-autoboost-gpu-value">
                  {settings.tempAutoBoostGpuC}°C
                </span>
              </div>
              <input
                id="temp-autoboost-gpu"
                type="range"
                min={65}
                max={85}
                step={1}
                disabled={!settings.tempAutoBoostEnabled}
                value={settings.tempAutoBoostGpuC}
                onChange={(e) =>
                  onUpdateSettings({ tempAutoBoostGpuC: Number(e.target.value) })
                }
                className="mt-2 w-full accent-[#3B82F6]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 text-sm">
                <label htmlFor="temp-autoboost-hold" className="font-medium text-[#E2E8F0] whitespace-nowrap">
                  Sustained Hot Hold
                </label>
                <span className="font-mono text-xs text-[#CBD5E1] tabular-nums" data-testid="temp-autoboost-hold-value">
                  {settings.tempAutoBoostHoldSeconds}s
                </span>
              </div>
              <input
                id="temp-autoboost-hold"
                type="range"
                min={3}
                max={30}
                step={1}
                disabled={!settings.tempAutoBoostEnabled}
                value={settings.tempAutoBoostHoldSeconds}
                onChange={(e) =>
                  onUpdateSettings({ tempAutoBoostHoldSeconds: Number(e.target.value) })
                }
                className="mt-2 w-full accent-[#3B82F6]"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Process Watcher, AC Power Reaction, Wake Re-Sync & BIOS Fail-Safes */}
      <section className="rounded-lg border border-[#1F2937] bg-[#121826]">
        <div className="border-b border-[#1F2937] px-6 py-4">
          <h2 className="text-base font-semibold text-[#F8FAFC]">
            Process Watcher, Power Events & BIOS Fail-Safes
          </h2>
          <p className="mt-0.5 text-sm text-[#94A3B8]">
            Event-driven power, sleep/wake, and process handling with Dell&apos;s stock thermal fail-safes preserved.
          </p>
        </div>

        <div className="divide-y divide-[#1A2234]">
          <div>
            <div
              className="grid grid-cols-1 divide-y divide-[#1A2234] md:grid-cols-2 md:divide-x md:divide-y-0"
              role="radiogroup"
              aria-label="Process detection mode"
            >
              {DETECTION_OPTIONS.map((opt) => {
                const selected = settings.detectionMode === opt.id;
                return (
                  <label
                    key={opt.id}
                    className={`flex cursor-pointer items-start gap-3.5 p-6 ${
                      selected ? 'bg-[#1D4ED8]/15' : 'bg-[#121826] hover:bg-[#161E2E]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="detection-mode"
                      value={opt.id}
                      checked={selected}
                      onChange={() => onUpdateSettings({ detectionMode: opt.id })}
                      className="mt-1 h-4 w-4 accent-[#3B82F6]"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F8FAFC]">{opt.title}</div>
                      <p className="mt-1 text-xs leading-relaxed text-[#CBD5E1]">{opt.detail}</p>
                      <p className="mt-2 font-mono text-xs text-[#94A3B8]">{opt.footprint}</p>
                    </div>
                  </label>
                );
              })}
            </div>

            {settings.detectionMode === 'polling' && (
              <div className="border-t border-[#1A2234] px-6 py-5">
                <div className="max-w-md">
                  <div className="flex items-center justify-between text-sm">
                    <label htmlFor="poll-interval" className="font-medium text-[#E2E8F0]">
                      Polling Interval
                    </label>
                    <span className="font-mono text-xs text-[#CBD5E1] tabular-nums">
                      {settings.pollIntervalSeconds}s
                    </span>
                  </div>
                  <input
                    id="poll-interval"
                    type="range"
                    min={2}
                    max={30}
                    step={1}
                    value={settings.pollIntervalSeconds}
                    onChange={(e) =>
                      onUpdateSettings({ pollIntervalSeconds: Number(e.target.value) })
                    }
                    className="mt-2 w-full accent-[#3B82F6]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
            <div className="space-y-5">
              <div>
                <div className="flex items-center justify-between text-sm">
                  <label htmlFor="launch-grace-delay" className="font-medium text-[#E2E8F0]">
                    Launch Grace Delay
                  </label>
                  <span className="font-mono text-xs text-[#CBD5E1] tabular-nums" data-testid="launch-grace-value">
                    {settings.launchGraceDelaySeconds === 0
                      ? 'Off (0s)'
                      : `${settings.launchGraceDelaySeconds}s`}
                  </span>
                </div>
                <input
                  id="launch-grace-delay"
                  type="range"
                  min={0}
                  max={30}
                  step={1}
                  value={settings.launchGraceDelaySeconds}
                  onChange={(e) =>
                    onUpdateSettings({ launchGraceDelaySeconds: Number(e.target.value) })
                  }
                  className="mt-2 w-full accent-[#3B82F6]"
                />
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Waits before ramping up fans so brief updaters, splash screens, or accidental app opens don&apos;t trigger fan spikes.
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between text-sm">
                  <label htmlFor="exit-cooldown" className="font-medium text-[#E2E8F0]">
                    Exit Cooldown Delay
                  </label>
                  <span className="font-mono text-xs text-[#CBD5E1] tabular-nums">
                    {settings.exitCooldownSeconds}s
                  </span>
                </div>
                <input
                  id="exit-cooldown"
                  type="range"
                  min={0}
                  max={60}
                  step={2}
                  value={settings.exitCooldownSeconds}
                  onChange={(e) =>
                    onUpdateSettings({ exitCooldownSeconds: Number(e.target.value) })
                  }
                  className="mt-2 w-full accent-[#3B82F6]"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="battery-fallback-select" className="block text-sm font-medium text-[#E2E8F0]">
                    Unplugged App Fallback
                  </label>
                  <select
                    id="battery-fallback-select"
                    value={settings.batteryFallbackPreset}
                    disabled={!settings.instantAcPowerReaction && !settings.skipOnBattery}
                    onChange={(e) =>
                      onUpdateSettings({ batteryFallbackPreset: e.target.value as ThermalPreset })
                    }
                    className="mt-2 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#3B82F6] focus:outline-none disabled:opacity-50"
                  >
                    {EXIT_RETURN_PRESETS.map((preset) => (
                      <option key={preset} value={preset}>
                        {PRESET_CATALOG[preset].label} ({getWmiHexForPreset(preset, settings.wmiTable)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="battery-idle-select" className="block text-sm font-medium text-[#E2E8F0]">
                    On-Battery Idle Profile
                  </label>
                  <select
                    id="battery-idle-select"
                    value={settings.batteryIdlePreset}
                    disabled={!settings.instantAcPowerReaction}
                    onChange={(e) =>
                      onUpdateSettings({ batteryIdlePreset: e.target.value as ThermalPreset })
                    }
                    className="mt-2 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#3B82F6] focus:outline-none disabled:opacity-50"
                  >
                    {EXIT_RETURN_PRESETS.map((preset) => (
                      <option key={preset} value={preset}>
                        {PRESET_CATALOG[preset].label} ({getWmiHexForPreset(preset, settings.wmiTable)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="text-xs text-[#94A3B8]">
                App Fallback drops Performance/G-Mode on unplug; Battery Idle sets your unplugged desktop profile (e.g. Quiet on battery, Balanced on AC).
              </p>
            </div>

            <div className="space-y-3.5">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  id="instant-ac-reaction-checkbox"
                  type="checkbox"
                  checked={settings.instantAcPowerReaction}
                  onChange={(e) =>
                    onUpdateSettings({ instantAcPowerReaction: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#F8FAFC]">
                    Instant AC charger plug / unplug reaction
                  </span>
                  <span className="mt-0.5 block text-xs text-[#94A3B8]">
                    Uses Battery Idle and blocks Performance/G-Mode while unplugged. Rechecks active apps on AC return.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  id="skip-on-battery-checkbox"
                  type="checkbox"
                  checked={settings.skipOnBattery}
                  onChange={(e) => onUpdateSettings({ skipOnBattery: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
                />
                <span className="text-sm font-medium text-[#F8FAFC]">
                  Block Performance/G-Mode on battery even when instant AC reaction is off
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  id="resync-on-wake-checkbox"
                  type="checkbox"
                  checked={settings.resyncOnWake}
                  onChange={(e) => onUpdateSettings({ resyncOnWake: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#F8FAFC]">
                    Re-sync profile on Windows 11 Sleep / Wake
                  </span>
                  <span className="mt-0.5 block text-xs text-[#94A3B8]">
                    Re-applies your active BIOS thermal profile when waking from Modern Standby so Dell&apos;s EC stays in sync.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  id="lock-screen-auto-quiet-checkbox"
                  type="checkbox"
                  checked={settings.lockScreenAutoQuiet}
                  onChange={(e) => onUpdateSettings({ lockScreenAutoQuiet: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#F8FAFC]">
                    Lock-screen auto-quiet on Win+L (temperature-gated)
                  </span>
                  <span className="mt-0.5 block text-xs text-[#94A3B8]">
                    Drops to Quiet when locked only if cool (≤ {LOCK_QUIET_CPU_MAX_C}°C CPU / ≤ {LOCK_QUIET_GPU_MAX_C}°C GPU). Keeps cooling if hot and immediately restores cooling at {LOCK_QUIET_WAKE_CPU_C}°C CPU / {LOCK_QUIET_WAKE_GPU_C}°C GPU or on unlock.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  id="sync-windows-power-checkbox"
                  type="checkbox"
                  checked={settings.syncWindowsPowerMode}
                  onChange={(e) => onUpdateSettings({ syncWindowsPowerMode: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#F8FAFC]">
                    Sync Windows 11 Power Mode automatically
                  </span>
                  <span className="mt-0.5 block text-xs text-[#94A3B8]">
                    Matches Quiet → Best Power Efficiency, Balanced → Balanced, and Performance/G-Mode → Best Performance.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  id="bios-failsafe-checkbox"
                  type="checkbox"
                  checked={settings.biosFailSafeGuard}
                  onChange={(e) => onUpdateSettings({ biosFailSafeGuard: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#F8FAFC]">
                    BIOS thermal fail-safe guard
                  </span>
                  <span className="mt-0.5 block text-xs text-[#94A3B8]">
                    Blocks Quiet if CPU ≥ {FAILSAFE_CPU_TEMP_C}°C or GPU ≥ {FAILSAFE_GPU_TEMP_C}°C, and restores Balanced safely on exit from G-Mode.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={settings.overlapProtection}
                  onChange={(e) => onUpdateSettings({ overlapProtection: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#F8FAFC]">
                    Multi-app overlap protection
                  </span>
                  <span className="mt-0.5 block text-xs text-[#94A3B8]">
                    Keeps the highest active profile until all matched apps and games close.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Windows 11 Security Hardening */}
      <section className="rounded-lg border border-[#1F2937] bg-[#121826]">
        <div className="border-b border-[#1F2937] px-6 py-4">
          <h2 className="text-base font-semibold text-[#F8FAFC]">
            Windows 11 Security Hardening
          </h2>
          <p className="mt-0.5 text-sm text-[#94A3B8]">
            Protects the elevated thermal watcher against tampering, duplicate instances, and unsafe child processes—with zero kernel drivers.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
          <div className="space-y-4">
            <div>
              <p className="text-sm font-medium text-[#F8FAFC]">Unsigned local installation</p>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                ThermSwitch compiles locally without creating or trusting certificates.
                Publisher locks still verify the signatures of watched applications.
              </p>
            </div>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                id="lock-programdata-checkbox"
                type="checkbox"
                checked={settings.lockConfigToProgramData}
                onChange={(e) => onUpdateSettings({ lockConfigToProgramData: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  Admin-locked config in %ProgramData%\ThermSwitch
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Prevents non-admin processes from editing <span className="font-mono text-[#CBD5E1]">apps.json</span> (uses <span className="font-mono text-[#CBD5E1]">%LOCALAPPDATA%</span> when unchecked).
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                id="config-integrity-backup-checkbox"
                type="checkbox"
                checked={settings.configIntegrityBackup}
                onChange={(e) => onUpdateSettings({ configIntegrityBackup: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  Config integrity backup (<span className="font-mono text-xs">apps.json.bak</span>) &amp; tamper recovery
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Stores a SHA-256 verified backup on every save and automatically recovers your rules if <span className="font-mono text-[#CBD5E1]">apps.json</span> is corrupted or tampered with.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3">
              <input
                id="verify-install-path-checkbox"
                type="checkbox"
                checked={settings.verifyInstallPathOnStartup}
                onChange={(e) =>
                  onUpdateSettings({ verifyInstallPathOnStartup: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#3B82F6]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F8FAFC]">
                  Install-path &amp; binary self-check on startup
                </span>
                <span className="mt-0.5 block text-xs text-[#94A3B8]">
                  Verifies launch from ACL-locked <span className="font-mono text-[#CBD5E1]">Program Files\ThermSwitch</span> and locks WMI strictly to the 4 safe Dell thermal methods.
                </span>
              </span>
            </label>
          </div>

          <div className="rounded-md border border-[#1F2937] bg-[#0F1522] p-4 text-xs leading-relaxed text-[#94A3B8]">
            <p className="font-medium text-[#E2E8F0]">Always-On Protections Built Into Every Install</p>
            <ul className="mt-2 space-y-1.5">
              <li>• Startup install-path &amp; binary self-check verifies launch from ACL-locked <span className="font-mono text-[#CBD5E1]">Program Files\ThermSwitch</span>.</li>
              <li>• Atomic <span className="font-mono text-[#CBD5E1]">apps.json</span> saves with SHA-256 integrity hash, <span className="font-mono text-[#CBD5E1]">apps.json.bak</span> tamper recovery, and 128 KB cap.</li>
              <li>• Optional exact folder &amp; Authenticode publisher lock prevents spoofed executables from triggering rules.</li>
              <li>• Single-instance mutex, System32-only DLL loading, zero kernel drivers, and verified silent uninstall cleanup (removes the login task and requests Balanced).</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Installed Windows 11 Boundary Notice + Reset */}
      <section className="flex flex-col gap-4 rounded-lg border border-[#1F2937] bg-[#121826] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-2xl">
          <h2 className="text-sm font-semibold text-[#F8FAFC]">
            Installed Windows 11 App · Zero BIOS Overrides · Zero Telemetry
          </h2>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Installs natively to <span className="font-mono text-xs text-[#CBD5E1]">%ProgramFiles%\ThermSwitch</span> with config in{' '}
            <span className="font-mono text-xs text-[#CBD5E1]">
              {settings.lockConfigToProgramData
                ? '%ProgramData%\\ThermSwitch\\apps.json'
                : '%LOCALAPPDATA%\\ThermSwitch\\apps.json'}
            </span>
            . Never runs in a browser and never installs OEM services.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {confirmReset ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onResetDefaults();
                  setConfirmReset(false);
                }}
                className="rounded-md bg-[#DC2626] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#B91C1C] whitespace-nowrap shrink-0"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-md border border-[#334155] bg-[#161E2E] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:bg-[#1E293B] whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="rounded-md border border-[#334155] bg-[#161E2E] px-4 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E293B] whitespace-nowrap shrink-0"
            >
              Reset Defaults
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

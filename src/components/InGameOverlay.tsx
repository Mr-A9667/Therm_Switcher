import { useEffect, useState } from 'react';
import { Pin, PinOff, X } from 'lucide-react';
import {
  OverlayCorner,
  OverlayHotkey,
  PRESET_CATALOG,
  PRESET_ORDER,
  ThermalPreset,
  ThermalSnapshot,
} from '../types';
import { formatRpm } from '../utils/presetEngine';
import { PRESET_ACCENTS } from '../utils/presetVisuals';
import { ThermSwitchLogo } from './ThermSwitchLogo';

interface InGameOverlayProps {
  isOpen: boolean;
  activePreset: ThermalPreset;
  sensors: ThermalSnapshot;
  hotkey: OverlayHotkey;
  corner: OverlayCorner;
  autoTuckSeconds: number;
  onSelectProfile: (preset: ThermalPreset) => void;
  onClose: () => void;
}

const EXPANDED_CORNER_CLASSES: Record<OverlayCorner, string> = {
  'top-left': 'left-5 top-16',
  'top-right': 'right-5 top-16',
  'bottom-left': 'left-5 bottom-5',
  'bottom-right': 'right-5 bottom-5',
};

const TUCKED_CORNER_CLASSES: Record<OverlayCorner, string> = {
  'top-left': 'left-0 top-28 justify-start pl-0.5',
  'top-right': 'right-0 top-28 justify-end pr-0.5',
  'bottom-left': 'left-0 bottom-20 justify-start pl-0.5',
  'bottom-right': 'right-0 bottom-20 justify-end pr-0.5',
};

export function InGameOverlay({
  isOpen,
  activePreset,
  sensors,
  hotkey,
  corner,
  autoTuckSeconds,
  onSelectProfile,
  onClose,
}: InGameOverlayProps) {
  const [isPinned, setIsPinned] = useState(false);
  const [isTucked, setIsTucked] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(autoTuckSeconds);
  const [isHovered, setIsHovered] = useState(false);

  // When opened via hotkey or button, start expanded and reset auto-tuck countdown
  useEffect(() => {
    if (!isOpen) {
      setIsTucked(false);
      return;
    }
    setIsTucked(false);
    setSecondsLeft(autoTuckSeconds);
    setIsHovered(false);
  }, [isOpen, autoTuckSeconds]);

  // Countdown to tuck cleanly into screen side edge when unpinned and not hovered
  useEffect(() => {
    if (!isOpen || isPinned || isTucked || autoTuckSeconds <= 0 || isHovered) return;
    if (secondsLeft <= 0) {
      setIsTucked(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [isOpen, isPinned, isTucked, autoTuckSeconds, isHovered, secondsLeft]);

  // Escape closes; Alt+1..4 switches profiles without stealing regular in-game 1-4 keys
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (!isTucked && event.altKey && !event.ctrlKey) {
        let idx = ['1', '2', '3', '4'].indexOf(event.key);
        if (idx === -1) {
          idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(event.code);
        }
        if (idx === -1) {
          idx = ['Numpad1', 'Numpad2', 'Numpad3', 'Numpad4'].indexOf(event.code);
        }
        if (idx !== -1) {
          event.preventDefault();
          onSelectProfile(PRESET_ORDER[idx]);
          if (autoTuckSeconds > 0) setSecondsLeft(autoTuckSeconds);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isTucked, autoTuckSeconds, onClose, onSelectProfile]);

  if (!isOpen) return null;

  const handleSelect = (preset: ThermalPreset) => {
    if (autoTuckSeconds > 0 && !isPinned) {
      setSecondsLeft(autoTuckSeconds);
    }
    onSelectProfile(preset);
  };

  const handleExpandFromEdge = () => {
    setIsTucked(false);
    setSecondsLeft(autoTuckSeconds);
  };

  const handleTogglePin = () => {
    setIsPinned((prev) => {
      const next = !prev;
      if (next) {
        setIsTucked(false);
      } else {
        setSecondsLeft(autoTuckSeconds);
      }
      return next;
    });
  };

  const activeAccent = PRESET_ACCENTS[activePreset];

  // Ultra-slim Samsung Edge Panel style handle (zero text/values, expands on hover or click)
  if (isTucked) {
    return (
      <button
        type="button"
        onClick={handleExpandFromEdge}
        onMouseEnter={handleExpandFromEdge}
        data-testid="ingame-overlay-tucked"
        data-corner={corner}
        aria-label="Expand tucked thermal overlay"
        title="Hover or click to expand ThermSwitch overlay"
        className={`group fixed ${TUCKED_CORNER_CLASSES[corner]} z-50 flex h-20 w-4 items-center focus:outline-none`}
      >
        <span
          aria-hidden="true"
          className={`block h-16 w-[5px] rounded-full transition-all duration-150 ${activeAccent.tuckHandleClass}`}
        />
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="In-game lightweight thermal overlay"
      data-testid="ingame-overlay"
      data-corner={corner}
      data-pinned={isPinned ? 'true' : 'false'}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`fixed ${EXPANDED_CORNER_CLASSES[corner]} z-50 w-[424px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-[#334155] bg-[#0E131E] p-4 text-[#F1F5F9] shadow-[0_24px_56px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.06)]`}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] ${activeAccent.topBarClass}`}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-14 ${activeAccent.glowClass}`}
      />
      <div className="relative flex items-center justify-between gap-2 pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <ThermSwitchLogo className="h-4 w-4 shrink-0" />
          <span className="truncate text-xs font-medium text-[#94A3B8] tabular-nums">
            ThermSwitch · {hotkey}
            {isPinned ? (
              <span className="text-[#60A5FA]"> · Pinned</span>
            ) : autoTuckSeconds > 0 ? (
              <span className="text-[#64748B]">
                {' '}· {isHovered ? 'Holding on hover' : `Tucks in ${secondsLeft}s`}
              </span>
            ) : null}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleTogglePin}
            aria-pressed={isPinned}
            aria-label={isPinned ? 'Unpin overlay' : 'Pin overlay open'}
            data-testid="overlay-pin-button"
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              isPinned
                ? 'border-[#3B82F6] bg-[#2563EB] text-white'
                : 'border-[#334155] bg-[#161E2E] text-[#CBD5E1] hover:border-[#475569] hover:text-white'
            }`}
          >
            {isPinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
            {isPinned ? 'Pinned' : 'Pin'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close in-game overlay"
            className="flex h-7 w-7 items-center justify-center rounded text-[#94A3B8] transition-colors hover:bg-[#1E293B] hover:text-[#F8FAFC]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 4 exact BIOS ACPI sensor readouts: CPU °C, CPU Fan RPM, GPU °C, Video Fan RPM */}
      <div className="grid grid-cols-[minmax(0,0.75fr)_minmax(0,1.35fr)_minmax(0,0.75fr)_minmax(0,1.35fr)] divide-x divide-[#1E293B] border-y border-[#1E293B] py-2.5">
        <div className="pr-3">
          <p className="text-[11px] text-[#94A3B8]">CPU</p>
          <p className="mt-1 font-mono text-[13px] font-semibold text-[#F8FAFC] tabular-nums">
            {sensors.cpuTempC}°C
          </p>
        </div>
        <div className="px-3">
          <p className="text-[11px] text-[#94A3B8]">CPU Fan</p>
          <p className="mt-1 font-mono text-xs font-semibold text-[#F8FAFC] tabular-nums whitespace-nowrap">
            {formatRpm(sensors.cpuFanRpm)}
          </p>
        </div>
        <div className="px-3">
          <p className="text-[11px] text-[#94A3B8]">GPU</p>
          <p className="mt-1 font-mono text-[13px] font-semibold text-[#F8FAFC] tabular-nums">
            {sensors.gpuTempC}°C
          </p>
        </div>
        <div className="pl-3">
          <p className="text-[11px] text-[#94A3B8]">Video Fan</p>
          <p className="mt-1 font-mono text-xs font-semibold text-[#F8FAFC] tabular-nums whitespace-nowrap">
            {formatRpm(sensors.videoFanRpm)}
          </p>
        </div>
      </div>

      {/* Simple 4-profile switcher including G-Mode */}
      <div
        role="group"
        aria-label="Overlay profile switcher"
        className="mt-3 grid grid-cols-4 gap-1.5"
      >
        {PRESET_ORDER.map((preset) => {
          const active = activePreset === preset;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => handleSelect(preset)}
              aria-pressed={active}
              className={`rounded-md border px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? PRESET_ACCENTS[preset].overlayActiveBtnClass
                  : 'border-[#334155] bg-[#161E2E] text-[#CBD5E1] hover:border-[#475569] hover:text-white'
              }`}
            >
              {preset === 'performance' ? 'Perf' : PRESET_CATALOG[preset].label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

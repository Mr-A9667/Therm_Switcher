import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  AppRule,
  DellWmiTable,
  EXIT_RETURN_PRESETS,
  ExitReturnChoice,
  getWmiHexForPreset,
  PRESET_CATALOG,
  PRESET_ORDER,
  ThermalPreset,
} from '../types';
import { validateAppRule } from '../utils/presetEngine';

interface GameRuleModalProps {
  isOpen: boolean;
  editingRule: AppRule | null;
  existingRules: AppRule[];
  defaultPreset: ThermalPreset;
  idlePreset: ThermalPreset;
  wmiTable: DellWmiTable;
  onClose: () => void;
  onSave: (rule: Omit<AppRule, 'id'>, editingId?: string) => void;
}

export function GameRuleModal({
  isOpen,
  editingRule,
  existingRules,
  defaultPreset,
  idlePreset,
  wmiTable,
  onClose,
  onSave,
}: GameRuleModalProps) {
  const [name, setName] = useState('');
  const [executable, setExecutable] = useState('');
  const [matchPath, setMatchPath] = useState('');
  const [requireExactPath, setRequireExactPath] = useState(false);
  const [expectedPublisher, setExpectedPublisher] = useState('');
  const [targetPreset, setTargetPreset] = useState<ThermalPreset>(defaultPreset);
  const [exitPreset, setExitPreset] = useState<ExitReturnChoice>('default');
  const [confirmRepair, setConfirmRepair] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [errors, setErrors] = useState<{
    name?: string;
    executable?: string;
    matchPath?: string;
    expectedPublisher?: string;
  }>({});

  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setConfirmRepair(false);
    if (editingRule) {
      setName(editingRule.name);
      setExecutable(editingRule.executable);
      setMatchPath(editingRule.matchPath ?? '');
      setRequireExactPath(Boolean(editingRule.requireExactPath));
      setExpectedPublisher(editingRule.expectedPublisher ?? '');
      setTargetPreset(editingRule.targetPreset);
      setExitPreset(editingRule.exitPreset);
      setEnabled(editingRule.invalidRestrictionReason ? editingRule.intendedEnabled === true : editingRule.enabled);
    } else {
      setName('');
      setExecutable('');
      setMatchPath('');
      setRequireExactPath(false);
      setExpectedPublisher('');
      setTargetPreset(defaultPreset);
      setExitPreset('default');
      setEnabled(true);
    }
    setErrors({});
    setTimeout(() => nameInputRef.current?.focus(), 20);
  }, [isOpen, editingRule, defaultPreset]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const validation = validateAppRule(
      { name, executable, matchPath, requireExactPath, expectedPublisher, confirmRepair },
      existingRules,
      editingRule?.id
    );

    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    onSave(
      {
        name: name.trim(),
        executable: validation.normalizedExecutable,
        matchPath: validation.normalizedMatchPath,
        requireExactPath: Boolean(validation.normalizedMatchPath && requireExactPath),
        expectedPublisher: validation.normalizedExpectedPublisher,
        targetPreset,
        exitPreset,
        enabled,
      },
      editingRule?.id
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-rule-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-lg border border-[#1F2937] bg-[#121826] shadow-xl">
        <div className="flex items-center justify-between border-b border-[#1F2937] px-6 py-4">
          <h2 id="app-rule-modal-title" className="text-base font-semibold text-[#F8FAFC]">
            {editingRule ? 'Edit App Rule' : 'Add Watched App'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-9 w-9 items-center justify-center rounded-md text-[#94A3B8] transition-colors hover:bg-[#1E293B] hover:text-[#F8FAFC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 px-6 py-5">
          <div>
            <label htmlFor="rule-app-name" className="block text-sm font-medium text-[#E2E8F0]">
              App or Game Title
            </label>
            <input
              ref={nameInputRef}
              id="rule-app-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              placeholder="e.g. Blender, OBS Studio, Hades II"
              className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20 focus:outline-none"
            />
            {errors.name && (
              <p role="alert" className="mt-1.5 text-xs font-medium text-[#F87171]">
                {errors.name}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="rule-executable" className="block text-sm font-medium text-[#E2E8F0]">
              Windows Executable
            </label>
            <input
              id="rule-executable"
              type="text"
              value={executable}
              onChange={(e) => {
                setExecutable(e.target.value);
                if (errors.executable) setErrors((prev) => ({ ...prev, executable: undefined }));
              }}
              placeholder="e.g. obs64.exe or Hades2.exe"
              className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 font-mono text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20 focus:outline-none"
            />
            {errors.executable && (
              <p role="alert" className="mt-1.5 text-xs font-medium text-[#F87171]">
                {errors.executable}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="rule-match-path" className="block text-sm font-medium text-[#E2E8F0]">
              Install Folder Filter <span className="font-normal text-[#64748B]">(Optional)</span>
            </label>
            <input
              id="rule-match-path"
              type="text"
              value={matchPath}
              onChange={(e) => {
                setMatchPath(e.target.value);
                setConfirmRepair(false);
                if (errors.matchPath) setErrors((prev) => ({ ...prev, matchPath: undefined }));
              }}
              placeholder="e.g. C:\Program Files\Unity\Hub\Editor"
              className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 font-mono text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20 focus:outline-none"
            />
            {errors.matchPath ? (
              <p role="alert" className="mt-1.5 text-xs font-medium text-[#F87171]">
                {errors.matchPath}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-[#64748B]">
                Auto-filled when using Browse .exe in Windows 11.
              </p>
            )}
            <label className="mt-2 flex cursor-pointer items-center gap-2">
              <input
                id="rule-require-exact-path"
                type="checkbox"
                checked={requireExactPath}
                onChange={(e) => {
                  setRequireExactPath(e.target.checked);
                  setConfirmRepair(false);
                  if (errors.matchPath) setErrors((prev) => ({ ...prev, matchPath: undefined }));
                }}
                className="h-3.5 w-3.5 rounded border-[#475569] bg-[#0B0F17] accent-[#3B82F6]"
              />
              <span className="text-xs text-[#CBD5E1]">
                Lock to exact .exe path (blocks spoofed executables in other folders)
              </span>
            </label>
          </div>

          <div>
            <label htmlFor="rule-expected-publisher" className="block text-sm font-medium text-[#E2E8F0]">
              Publisher Lock <span className="font-normal text-[#64748B]">(Optional anti-spoofing)</span>
            </label>
            <input
              id="rule-expected-publisher"
              type="text"
              value={expectedPublisher}
              onChange={(e) => {
                setExpectedPublisher(e.target.value);
                if (errors.expectedPublisher) {
                  setErrors((prev) => ({ ...prev, expectedPublisher: undefined }));
                }
              }}
              placeholder="e.g. Riot Games, Inc. or Blender Foundation"
              className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 font-mono text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20 focus:outline-none"
            />
            {errors.expectedPublisher ? (
              <p role="alert" className="mt-1.5 text-xs font-medium text-[#F87171]">
                {errors.expectedPublisher}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-[#64748B]">
                Verifies the running .exe Authenticode signer on Windows 11 (auto-detected on Browse .exe).
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="rule-preset" className="block text-sm font-medium text-[#E2E8F0]">
                Profile on Launch
              </label>
              <select
                id="rule-preset"
                value={targetPreset}
                onChange={(e) => setTargetPreset(e.target.value as ThermalPreset)}
                className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20 focus:outline-none"
              >
                {PRESET_ORDER.map((preset) => (
                  <option key={preset} value={preset}>
                    {PRESET_CATALOG[preset].label} ({getWmiHexForPreset(preset, wmiTable)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="rule-exit-preset" className="block text-sm font-medium text-[#E2E8F0]">
                Return on Exit
              </label>
              <select
                id="rule-exit-preset"
                value={exitPreset}
                onChange={(e) => setExitPreset(e.target.value as ExitReturnChoice)}
                className="mt-1.5 w-full rounded-md border border-[#334155] bg-[#0B0F17] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20 focus:outline-none"
              >
                <option value="default">
                  Default ({PRESET_CATALOG[idlePreset].label})
                </option>
                {EXIT_RETURN_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {PRESET_CATALOG[preset].label} ({getWmiHexForPreset(preset, wmiTable)})
                  </option>
                ))}
                <option value="keep">Keep current profile</option>
              </select>
            </div>
          </div>

          <p className="text-xs text-[#94A3B8]">
            Uses stock Dell G15 5511 BIOS profiles only—never overrides BIOS settings or overclocks.
          </p>

          {editingRule?.invalidRestrictionReason && (
            <label className="flex items-start gap-2 text-sm text-[#FBBF24]">
              <input type="checkbox" checked={confirmRepair} onChange={e => setConfirmRepair(e.target.checked)} className="mt-1" />
              <span>
                {editingRule.invalidRestrictionReason}. I want to replace the invalid restriction
                with the settings shown above{!matchPath ? ' (any folder)' : ''}.
              </span>
            </label>
          )}
          <label className="flex cursor-pointer items-center gap-2.5 pt-1">
            <input
              id="rule-enabled"
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-[#475569] bg-[#0B0F17] accent-[#3B82F6]"
            />
            <span className="text-sm text-[#CBD5E1]">
              Watch this executable immediately
            </span>
          </label>

          <div className="flex items-center justify-end gap-3 border-t border-[#1F2937] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#334155] bg-[#161E2E] px-4 py-2 text-sm font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              {editingRule ? 'Save Changes' : 'Save App Rule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

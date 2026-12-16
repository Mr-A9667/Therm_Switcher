import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  AppRule,
  EXIT_RETURN_PRESETS,
  ExitReturnChoice,
  PRESET_CATALOG,
  PRESET_ORDER,
  ThermalPreset,
} from '../types';
import { getAppMonogram } from '../utils/presetVisuals';

interface GameRulesViewProps {
  rules: AppRule[];
  idlePreset: ThermalPreset;
  autoRevertOnExit: boolean;
  onOpenAddModal: () => void;
  onEditRule: (rule: AppRule) => void;
  onToggleRule: (id: string) => void;
  onChangeRulePreset: (id: string, preset: ThermalPreset) => void;
  onChangeRuleExitPreset: (id: string, exitPreset: ExitReturnChoice) => void;
  onDeleteRule: (id: string) => void;
}

export function GameRulesView({
  rules,
  idlePreset,
  autoRevertOnExit,
  onOpenAddModal,
  onEditRule,
  onToggleRule,
  onChangeRulePreset,
  onChangeRuleExitPreset,
  onDeleteRule,
}: GameRulesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [presetFilter, setPresetFilter] = useState<'all' | ThermalPreset>('all');

  const filteredRules = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return rules.filter((rule) => {
      if (presetFilter !== 'all' && rule.targetPreset !== presetFilter) {
        return false;
      }
      if (!query) return true;
      return (
        rule.name.toLowerCase().includes(query) ||
        rule.executable.toLowerCase().includes(query) ||
        (rule.matchPath ?? '').toLowerCase().includes(query) ||
        (rule.expectedPublisher ?? '').toLowerCase().includes(query)
      );
    });
  }, [rules, searchQuery, presetFilter]);

  return (
    <section className="rounded-lg border border-[#1F2937] bg-[#121826] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
      {/* Toolbar */}
      <div className="flex flex-col gap-4 border-b border-[#1F2937] px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[#F8FAFC]">Watched Apps & Games</h2>
          <p className="mt-0.5 text-sm text-[#94A3B8] tabular-nums">
            {rules.filter((r) => r.enabled).length} active · {rules.length} total rules · Auto-revert on exit:{' '}
            <span className="text-[#CBD5E1]">
              {autoRevertOnExit ? PRESET_CATALOG[idlePreset].label : 'Off'}
            </span>
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="search"
            aria-label="Search app rules"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by app, game, or .exe..."
            className="w-full rounded-md border border-[#334155] bg-[#0B0F17] py-2 pl-9 pr-3 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20 focus:outline-none"
          />
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] bg-[#0F1522] px-6 py-3">
        <div
          role="group"
          aria-label="Filter rules by launch profile"
          className="inline-flex flex-wrap items-center gap-1 rounded-md border border-[#1F2937] bg-[#0B0F17] p-0.5"
        >
          <button
            type="button"
            onClick={() => setPresetFilter('all')}
            aria-pressed={presetFilter === 'all'}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              presetFilter === 'all'
                ? 'bg-[#2563EB] text-white'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            All Profiles
          </button>
          {PRESET_ORDER.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setPresetFilter(preset)}
              aria-pressed={presetFilter === preset}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                presetFilter === preset
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              {PRESET_CATALOG[preset].label}
            </button>
          ))}
        </div>
        <span className="text-xs text-[#64748B]">
          Works for any Windows .exe · Stock BIOS profiles only
        </span>
      </div>

      {/* Table / Empty States */}
      {rules.length === 0 ? (
        <div className="px-6 py-14 text-center">
          <p className="text-sm font-medium text-[#F8FAFC]">No watched apps configured</p>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Add any Windows app or game executable to switch profiles on launch and return automatically on exit.
          </p>
          <button
            type="button"
            onClick={onOpenAddModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8]"
          >
            <Plus className="h-4 w-4" />
            Add First App
          </button>
        </div>
      ) : filteredRules.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-[#F8FAFC]">No rules match your current filter</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setPresetFilter('all');
            }}
            className="mt-3 rounded-md border border-[#334155] bg-[#161E2E] px-3.5 py-1.5 text-xs font-medium text-[#CBD5E1] hover:bg-[#1E293B]"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm" data-testid="app-rules-table">
            <thead>
              <tr className="border-b border-[#1F2937] text-xs font-medium text-[#94A3B8]">
                <th className="py-3 pl-6 pr-3 font-medium">Watch</th>
                <th className="px-3 py-3 font-medium">App / Game</th>
                <th className="px-3 py-3 font-medium">Executable</th>
                <th className="px-3 py-3 font-medium">On Launch</th>
                <th className="px-3 py-3 font-medium">On Exit</th>
                <th className="py-3 pl-3 pr-6 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A2234]">
              {filteredRules.map((rule) => (
                <tr
                  key={rule.id}
                  className={`transition-colors hover:bg-[#161E2E] ${
                    !rule.enabled ? 'opacity-55' : ''
                  }`}
                >
                  <td className="py-3 pl-6 pr-3">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      disabled={Boolean(rule.invalidRestrictionReason)}
                      aria-label={`${rule.enabled ? 'Disable' : 'Enable'} rule for ${rule.name}`}
                      onClick={() => onToggleRule(rule.id)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        rule.invalidRestrictionReason
                          ? 'cursor-not-allowed bg-[#334155]'
                          : rule.enabled
                            ? 'cursor-pointer bg-[#2563EB]'
                            : 'cursor-pointer bg-[#334155]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          rule.enabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </td>
                  <td className="px-3 py-3 font-medium text-[#F1F5F9]">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#263246] bg-[#161E2E] font-mono text-[11px] font-semibold text-[#94A3B8]"
                      >
                        {getAppMonogram(rule.name, rule.executable)}
                      </span>
                      <span>{rule.name}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3 font-mono text-xs text-[#94A3B8]">
                    <div>{rule.executable}</div>
                    {rule.invalidRestrictionReason && (
                      <div className="mt-0.5 text-[11px] font-medium text-[#F87171]">
                        Disabled: {rule.invalidRestrictionReason}
                      </div>
                    )}
                    {rule.matchPath && (
                      <div
                        className="mt-0.5 max-w-[260px] truncate text-[11px] text-[#64748B]"
                        title={rule.requireExactPath ? `Exact path lock: ${rule.matchPath}` : rule.matchPath}
                      >
                        {rule.requireExactPath ? `Exact: ${rule.matchPath}` : rule.matchPath}
                      </div>
                    )}
                    {rule.expectedPublisher && (
                      <div
                        className="mt-0.5 max-w-[260px] truncate text-[11px] text-[#60A5FA]"
                        title={`Signed publisher lock: ${rule.expectedPublisher}`}
                      >
                        Signed: {rule.expectedPublisher}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <select
                      aria-label={`Launch profile for ${rule.name}`}
                      value={rule.targetPreset}
                      onChange={(e) =>
                        onChangeRulePreset(rule.id, e.target.value as ThermalPreset)
                      }
                      className="rounded-md border border-[#334155] bg-[#0B0F17] px-2.5 py-1.5 text-xs font-medium text-[#F1F5F9] focus:border-[#3B82F6] focus:outline-none"
                    >
                      {PRESET_ORDER.map((preset) => (
                        <option key={preset} value={preset}>
                          {PRESET_CATALOG[preset].label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-3">
                    <select
                      aria-label={`Exit return profile for ${rule.name}`}
                      value={rule.exitPreset}
                      onChange={(e) =>
                        onChangeRuleExitPreset(rule.id, e.target.value as ExitReturnChoice)
                      }
                      className="rounded-md border border-[#334155] bg-[#0B0F17] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] focus:border-[#3B82F6] focus:outline-none"
                    >
                      <option value="default">
                        Default ({PRESET_CATALOG[idlePreset].label})
                      </option>
                      {EXIT_RETURN_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {PRESET_CATALOG[preset].label}
                        </option>
                      ))}
                      <option value="keep">Keep current</option>
                    </select>
                  </td>
                  <td className="py-3 pl-3 pr-6 text-right">
                    <div className="inline-flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onEditRule(rule)}
                        aria-label={`Edit ${rule.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#94A3B8] transition-colors hover:bg-[#1E293B] hover:text-[#F8FAFC]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRule(rule.id)}
                        aria-label={`Remove ${rule.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#94A3B8] transition-colors hover:bg-[#7F1D1D]/40 hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

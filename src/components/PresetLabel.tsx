import {
  DellWmiTable,
  getWmiHexForPreset,
  PRESET_CATALOG,
  ThermalPreset,
} from '../types';

interface PresetLabelProps {
  preset: ThermalPreset;
  wmiTable?: DellWmiTable;
  showCode?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const PRESET_TEXT_COLORS: Record<ThermalPreset, string> = {
  quiet: 'text-[#94A3B8]',
  balanced: 'text-[#4ADE80]',
  performance: 'text-[#FBBF24]',
  g_mode: 'text-[#60A5FA]',
};

export function PresetLabel({
  preset,
  wmiTable = 'ustt',
  showCode = false,
  size = 'sm',
}: PresetLabelProps) {
  const info = PRESET_CATALOG[preset];
  const sizeClass =
    size === 'lg'
      ? 'text-2xl font-semibold tracking-tight'
      : size === 'md'
      ? 'text-base font-semibold'
      : 'text-sm font-medium';

  return (
    <span className="inline-flex items-baseline gap-2 whitespace-nowrap">
      <span className={`${sizeClass} ${PRESET_TEXT_COLORS[preset]}`}>{info.label}</span>
      {showCode && (
        <span className="font-mono text-xs text-[#64748B] tabular-nums">
          {getWmiHexForPreset(preset, wmiTable)}
        </span>
      )}
    </span>
  );
}

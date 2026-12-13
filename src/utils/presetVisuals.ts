import { ThermalPreset } from '../types';

export interface PresetAccentTokens {
  label: string;
  hex: string;
  topBarClass: string;
  glowClass: string;
  glowStyle: string;
  osdBorderClass: string;
  osdBarClass: string;
  osdTitleClass: string;
  tuckHandleClass: string;
  overlayActiveBtnClass: string;
}

export const PRESET_ACCENTS: Record<ThermalPreset, PresetAccentTokens> = {
  quiet: {
    label: 'Quiet',
    hex: '#10B981',
    topBarClass: 'bg-[#10B981]',
    glowClass: 'bg-gradient-to-b from-[#10B981]/12 via-[#10B981]/4 to-transparent',
    glowStyle: 'radial-gradient(ellipse at 25% 0%, rgba(16, 185, 129, 0.14), transparent 72%)',
    osdBorderClass: 'border-[#10B981]/50',
    osdBarClass: 'bg-[#10B981]',
    osdTitleClass: 'text-[#A7F3D0]',
    tuckHandleClass:
      'bg-[#10B981]/75 shadow-[0_0_8px_rgba(16,185,129,0.4)] group-hover:w-[7px] group-hover:bg-[#34D399]',
    overlayActiveBtnClass: 'border-[#10B981] bg-[#059669] text-white',
  },
  balanced: {
    label: 'Balanced',
    hex: '#3B82F6',
    topBarClass: 'bg-[#3B82F6]',
    glowClass: 'bg-gradient-to-b from-[#3B82F6]/12 via-[#3B82F6]/4 to-transparent',
    glowStyle: 'radial-gradient(ellipse at 25% 0%, rgba(59, 130, 246, 0.14), transparent 72%)',
    osdBorderClass: 'border-[#3B82F6]/50',
    osdBarClass: 'bg-[#3B82F6]',
    osdTitleClass: 'text-[#F8FAFC]',
    tuckHandleClass:
      'bg-[#60A5FA]/75 shadow-[0_0_8px_rgba(59,130,246,0.35)] group-hover:w-[7px] group-hover:bg-[#60A5FA]',
    overlayActiveBtnClass: 'border-[#3B82F6] bg-[#2563EB] text-white',
  },
  performance: {
    label: 'Performance',
    hex: '#F59E0B',
    topBarClass: 'bg-[#F59E0B]',
    glowClass: 'bg-gradient-to-b from-[#F59E0B]/12 via-[#F59E0B]/4 to-transparent',
    glowStyle: 'radial-gradient(ellipse at 25% 0%, rgba(245, 158, 11, 0.14), transparent 72%)',
    osdBorderClass: 'border-[#F59E0B]/55',
    osdBarClass: 'bg-[#F59E0B]',
    osdTitleClass: 'text-[#FDE68A]',
    tuckHandleClass:
      'bg-[#F59E0B]/80 shadow-[0_0_8px_rgba(245,158,11,0.4)] group-hover:w-[7px] group-hover:bg-[#FBBF24]',
    overlayActiveBtnClass: 'border-[#D97706] bg-[#B45309] text-white',
  },
  g_mode: {
    label: 'G-Mode',
    hex: '#FBBF24',
    topBarClass: 'bg-gradient-to-r from-[#F59E0B] via-[#FBBF24] to-[#38BDF8]',
    glowClass: 'bg-gradient-to-b from-[#FBBF24]/14 via-[#38BDF8]/5 to-transparent',
    glowStyle:
      'radial-gradient(ellipse at 25% 0%, rgba(245, 158, 11, 0.17), rgba(56, 189, 248, 0.06) 52%, transparent 78%)',
    osdBorderClass: 'border-[#FBBF24]/65',
    osdBarClass: 'bg-gradient-to-r from-[#F59E0B] to-[#38BDF8]',
    osdTitleClass: 'text-[#FEF08A]',
    tuckHandleClass:
      'bg-[#FBBF24]/85 shadow-[0_0_10px_rgba(251,191,36,0.5)] group-hover:w-[7px] group-hover:bg-[#FDE047]',
    overlayActiveBtnClass: 'border-[#F59E0B] bg-[#B45309] text-white',
  },
};

export interface ThermalGaugeMetrics {
  percent: number;
  tone: 'cool' | 'warm' | 'hot';
  barColorHex: string;
  strokeColorHex: string;
}

export function computeThermalGauge(
  tempC: number,
  warnTempC: number,
  hotTempC: number,
  minTempC = 30,
  maxTempC = 100
): ThermalGaugeMetrics {
  const clamped = Math.max(minTempC, Math.min(maxTempC, tempC));
  const percent = Math.round(((clamped - minTempC) / Math.max(1, maxTempC - minTempC)) * 100);

  if (tempC >= hotTempC) {
    return {
      percent: Math.max(6, Math.min(100, percent)),
      tone: 'hot',
      barColorHex: '#EF4444',
      strokeColorHex: '#F87171',
    };
  }
  if (tempC >= warnTempC) {
    return {
      percent: Math.max(6, Math.min(100, percent)),
      tone: 'warm',
      barColorHex: '#F59E0B',
      strokeColorHex: '#FBBF24',
    };
  }
  return {
    percent: Math.max(6, Math.min(100, percent)),
    tone: 'cool',
    barColorHex: '#3B82F6',
    strokeColorHex: '#60A5FA',
  };
}

export interface SparklineGeometry {
  linePath: string;
  areaPath: string;
}

export function buildSparklinePaths(
  samples: number[],
  width: number,
  height: number,
  minVal = 30,
  maxVal = 100
): SparklineGeometry {
  if (samples.length === 0 || width <= 0 || height <= 0) {
    return { linePath: '', areaPath: '' };
  }

  const pts = samples.length === 1 ? [samples[0], samples[0]] : samples;
  const span = Math.max(1, maxVal - minVal);
  const padY = 2;
  const usableH = Math.max(1, height - padY * 2);

  const coords = pts.map((v, idx) => {
    const x = Number(((idx / (pts.length - 1)) * width).toFixed(2));
    const norm = Math.max(0, Math.min(1, (v - minVal) / span));
    const y = Number((padY + (1 - norm) * usableH).toFixed(2));
    return { x, y };
  });

  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`)
    .join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x} ${height} L${coords[0].x} ${height} Z`;

  return { linePath, areaPath };
}

export function getAppMonogram(name: string, executable: string): string {
  const source = (name || executable || 'A').trim();
  const match = source.match(/[A-Za-z0-9]/);
  return match ? match[0].toUpperCase() : 'A';
}

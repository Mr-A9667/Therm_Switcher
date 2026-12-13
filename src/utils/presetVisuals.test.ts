import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSparklinePaths,
  computeThermalGauge,
  getAppMonogram,
  PRESET_ACCENTS,
} from './presetVisuals';
import { PRESET_ORDER } from '../types';

test('PRESET_ACCENTS defines distinct visual tokens for all 4 presets', () => {
  for (const preset of PRESET_ORDER) {
    const accent = PRESET_ACCENTS[preset];
    assert.ok(accent);
    assert.ok(accent.hex.startsWith('#'));
    assert.ok(accent.topBarClass.length > 0);
    assert.ok(accent.osdBarClass.length > 0);
    assert.ok(accent.tuckHandleClass.length > 0);
  }
});

test('computeThermalGauge classifies cool, warm, and hot temperatures with clamped percentages', () => {
  const cool = computeThermalGauge(47, 75, 88);
  assert.equal(cool.tone, 'cool');
  assert.ok(cool.percent >= 20 && cool.percent <= 30);

  const warm = computeThermalGauge(78, 75, 88);
  assert.equal(warm.tone, 'warm');
  assert.equal(warm.barColorHex, '#F59E0B');

  const hot = computeThermalGauge(96, 75, 88);
  assert.equal(hot.tone, 'hot');
  assert.equal(hot.barColorHex, '#EF4444');
  assert.ok(hot.percent <= 100);

  const floor = computeThermalGauge(10, 75, 88);
  assert.equal(floor.percent, 6);
});

test('buildSparklinePaths generates valid SVG line and area paths for single and multi-point histories', () => {
  const empty = buildSparklinePaths([], 100, 24);
  assert.equal(empty.linePath, '');
  assert.equal(empty.areaPath, '');

  const single = buildSparklinePaths([50], 100, 24);
  assert.ok(single.linePath.startsWith('M0 '));
  assert.ok(single.areaPath.endsWith('Z'));

  const multi = buildSparklinePaths([45, 55, 72, 88], 120, 24, 30, 100);
  assert.ok(multi.linePath.startsWith('M0 '));
  assert.ok(multi.linePath.includes('L120 '));
  assert.ok(multi.areaPath.endsWith('L120 24 L0 24 Z'));
});

test('getAppMonogram extracts clean uppercase initial with fallback', () => {
  assert.equal(getAppMonogram('Cyberpunk 2077', 'Cyberpunk2077.exe'), 'C');
  assert.equal(getAppMonogram('', 'blender.exe'), 'B');
  assert.equal(getAppMonogram('  ', ''), 'A');
});

// src/utils/__tests__/chartTheme.test.js
import { describe, it, expect, beforeAll } from 'vitest';
import { darkColor, darkOption } from '../chartTheme';

const VARS = { '--c-white': '22 24 29', '--c-slate-700': '192 200 212', '--c-slate-100': '33 38 49' };

beforeAll(() => {
  globalThis.document = { documentElement: {} };
  globalThis.getComputedStyle = () => ({ getPropertyValue: (k) => VARS[k] ?? '' });
});

describe('darkColor', () => {
  it('swaps light neutrals for their dark variables', () => {
    expect(darkColor('#334155')).toBe('rgb(192, 200, 212)');
    expect(darkColor('#fff')).toBe('rgb(22, 24, 29)');
    expect(darkColor('rgba(255,255,255,0.85)')).toBe('rgba(22, 24, 29, 0.85)');
  });

  it('leaves data colours and other strings alone', () => {
    expect(darkColor('#f59e0b')).toBe('#f59e0b');
    expect(darkColor('bold')).toBe('bold');
  });
});

describe('darkOption', () => {
  it('maps nested colours without touching numbers or functions', () => {
    const fmt = (v) => v;
    const out = darkOption({
      xAxis: { axisLabel: { color: '#334155', formatter: fmt } },
      series: [{ data: [[1, 2], [3, 4]], itemStyle: { color: '#f59e0b' } }, { data: [1, 2, 3] }],
      splitLine: { lineStyle: { color: '#f1f5f9' } },
    });
    expect(out.xAxis.axisLabel).toEqual({ color: 'rgb(192, 200, 212)', formatter: fmt });
    expect(out.series[0].data).toEqual([[1, 2], [3, 4]]);
    expect(out.series[0].itemStyle.color).toBe('#f59e0b');
    expect(out.splitLine.lineStyle.color).toBe('rgb(33, 38, 49)');
  });
});

import { describe, it, expect } from 'vitest';
import { buildDispatchOption } from '../resultCharts.js';

describe('buildDispatchOption', () => {
  it('handles hourly results with millions of dispatch values (no call-stack overflow)', () => {
    const n = 8760;
    const dispatch = {};
    for (let i = 0; i < 300; i++) dispatch[`r${i}::pv`] = new Array(n).fill(1000);
    dispatch['r0::pv'][42] = 5e6;
    const opt = buildDispatchOption({ dispatch }, { timestamps: new Array(n).fill('t') }, { colorFn: () => '#000' });
    expect(opt).not.toBeNull();
    expect(opt.series.length).toBe(300);
  });
});

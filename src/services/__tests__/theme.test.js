// src/services/__tests__/theme.test.js
import { describe, it, expect } from 'vitest';
import { resolveTheme } from '../theme';

describe('resolveTheme', () => {
  it('uses an explicit choice regardless of the OS', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('follows the OS for system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('falls back to light for unknown values', () => {
    expect(resolveTheme(undefined, true)).toBe('light');
    expect(resolveTheme('sepia', true)).toBe('light');
  });
});

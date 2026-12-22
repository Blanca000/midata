import { describe, expect, it } from 'vitest';
import { normalizeMexicanPhone } from './phone';

describe('normalizeMexicanPhone', () => {
  it('normalizes valid 10-digit and 52-prefixed Mexican phone numbers to 12 digits', () => {
    expect(normalizeMexicanPhone('(81) 80102534')).toBe('528180102534');
    expect(normalizeMexicanPhone('811 7432127')).toBe('528117432127');
    expect(normalizeMexicanPhone('52 8110444955')).toBe('528110444955');
    expect(normalizeMexicanPhone('52528115834066')).toBe('528115834066');
    expect(normalizeMexicanPhone('+52 (81) 1234-5678')).toBe('528112345678');
  });

  it('returns null for empty, S/D, nullish, or invalid-length phone values', () => {
    expect(normalizeMexicanPhone('S/D')).toBeNull();
    expect(normalizeMexicanPhone(' s/d ')).toBeNull();
    expect(normalizeMexicanPhone('')).toBeNull();
    expect(normalizeMexicanPhone('   ')).toBeNull();
    expect(normalizeMexicanPhone(null)).toBeNull();
    expect(normalizeMexicanPhone(undefined)).toBeNull();
    expect(normalizeMexicanPhone('12345')).toBeNull();
    expect(normalizeMexicanPhone('811234567890')).toBeNull();
  });
});

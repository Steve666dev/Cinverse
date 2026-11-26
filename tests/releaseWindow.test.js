import { describe, it, expect } from 'vitest';
import {
  parseYMD,
  toDayNumber,
  daysUntil,
  inWindow,
  statusLabel,
  getIndiaToday
} from '../lib/releaseWindow.js';
import { getReleaseStatus } from '../server/verifyMovie.js';
import { computeReleaseStatus, isInDisplayWindow } from '../src/utils/releaseStatus';

describe('Shared releaseWindow single source of truth', () => {
  it('maintains 100% parity across all offsets -30..+60 between statusLabel, server getReleaseStatus, and client computeReleaseStatus', () => {
    const today = '2026-11-24';
    const baseDay = toDayNumber(2026, 11, 24);

    for (let offset = -30; offset <= 60; offset++) {
      const dt = new Date((baseDay + offset) * 86400000);
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      const iso = `${y}-${m}-${d}`;

      const sharedLabel = statusLabel(iso, today);
      const clientLabel = computeReleaseStatus(iso, today);
      const serverLabel = getReleaseStatus(iso, today).status;

      expect(clientLabel).toBe(sharedLabel);
      expect(serverLabel).toBe(sharedLabel);
      expect(isInDisplayWindow(iso, today)).toBe(inWindow(iso, today));
      expect(sharedLabel).not.toBe('Not currently showing');
    }
  });

  it('enforces exact boundaries -21, -20, 0, +45, +46', () => {
    const today = '2026-11-24';
    expect(inWindow('2026-11-03', today)).toBe(false); // -21
    expect(statusLabel('2026-11-03', today)).toBe('');

    expect(inWindow('2026-11-04', today)).toBe(true); // -20
    expect(statusLabel('2026-11-04', today)).toBe('Released 20 days ago • Now in Theaters');

    expect(inWindow('2026-11-24', today)).toBe(true); // 0
    expect(statusLabel('2026-11-24', today)).toBe('Releasing Today');

    expect(inWindow('2027-01-08', today)).toBe(true); // +45
    expect(statusLabel('2027-01-08', today)).toBe('Releasing in 45 days • 08 Jan 2027');

    expect(inWindow('2027-01-09', today)).toBe(false); // +46
    expect(statusLabel('2027-01-09', today)).toBe('');
  });

  it('handles leap day and year boundaries cleanly', () => {
    expect(parseYMD('2024-02-29')).toEqual({ y: 2024, m: 2, d: 29 });
    expect(parseYMD('2025-02-29')).toBeNull();
    expect(daysUntil('2024-03-01', '2024-02-28')).toBe(2);
    expect(daysUntil('2025-03-01', '2025-02-28')).toBe(1);
    expect(statusLabel('2027-01-05', '2026-12-28')).toBe('Releasing in 8 days • 05 Jan 2027');
  });

  it('rejects calendar-invalid dates and never returns "Not currently showing"', () => {
    for (const invalid of ['2026-02-31', '2026-04-31', '2026-13-01', 'not-a-date', '']) {
      expect(parseYMD(invalid)).toBeNull();
      expect(inWindow(invalid, '2026-11-24')).toBe(false);
      expect(statusLabel(invalid, '2026-11-24')).toBe('');
      expect(getReleaseStatus(invalid, '2026-11-24').status).toBe('');
      expect(computeReleaseStatus(invalid, '2026-11-24')).toBe('');
    }
  });

  it('evaluates Asia/Kolkata IST calendar date identically regardless of process TZ at 2026-11-25T19:00Z', () => {
    const instant = new Date('2026-11-25T19:00:00Z');
    const indiaToday = getIndiaToday(instant);
    expect(indiaToday.iso).toBe('2026-11-26');
    expect(statusLabel('2026-11-20', indiaToday)).toBe('Released 6 days ago • Now in Theaters');
    expect(computeReleaseStatus('2026-11-20', instant)).toBe('Released 6 days ago • Now in Theaters');
  });
});

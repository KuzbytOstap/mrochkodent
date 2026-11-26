import {
  addDays,
  isoWeekday,
  isValidDate,
  kyivDateOf,
  kyivToUtc,
  minutesToTime,
  timeToMinutes,
} from './kyiv-time.js';

describe('kyiv-time', () => {
  it('converts local Kyiv time to UTC in winter (UTC+2) and summer (UTC+3)', () => {
    expect(kyivToUtc('2026-12-01', 9 * 60).toISOString()).toBe(
      '2026-12-01T07:00:00.000Z',
    );
    expect(kyivToUtc('2026-07-01', 9 * 60).toISOString()).toBe(
      '2026-07-01T06:00:00.000Z',
    );
  });

  it('keeps wall-clock time on the days when clocks change', () => {
    // 29.03.2026 о 03:00 годинник переводиться на 04:00.
    expect(kyivToUtc('2026-03-29', 9 * 60).toISOString()).toBe(
      '2026-03-29T06:00:00.000Z',
    );
    expect(kyivToUtc('2026-03-29', 0).toISOString()).toBe(
      '2026-03-28T22:00:00.000Z',
    );
    // 25.10.2026 о 04:00 годинник переводиться на 03:00.
    expect(kyivToUtc('2026-10-25', 9 * 60).toISOString()).toBe(
      '2026-10-25T07:00:00.000Z',
    );
  });

  it('returns the Kyiv calendar date of an instant', () => {
    expect(kyivDateOf(new Date('2026-12-01T21:59:59Z'))).toBe('2026-12-01');
    expect(kyivDateOf(new Date('2026-12-01T22:00:00Z'))).toBe('2026-12-02');
    expect(kyivDateOf(new Date('2026-07-01T21:00:00Z'))).toBe('2026-07-02');
  });

  it('handles weekdays, date arithmetic and validation', () => {
    expect(isoWeekday('2026-11-16')).toBe(1);
    expect(isoWeekday('2026-11-22')).toBe(7);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(isValidDate('2026-02-28')).toBe(true);
    expect(isValidDate('2026-02-31')).toBe(false);
    expect(isValidDate('2026-2-1')).toBe(false);
  });

  it('converts between HH:MM and minutes', () => {
    expect(timeToMinutes('09:30')).toBe(570);
    expect(timeToMinutes('24:00')).toBe(1440);
    expect(minutesToTime(570)).toBe('09:30');
    expect(() => timeToMinutes('24:01')).toThrow();
    expect(() => timeToMinutes('12:60')).toThrow();
  });
});

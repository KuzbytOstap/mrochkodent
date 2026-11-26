import { computeSlots, DoctorSchedule } from './slots.js';

// 2026-12-01 це вівторок, у Києві UTC+2.
const DATE = '2026-12-01';
const options = {
  durationMinutes: 60,
  stepMinutes: 30,
  notBefore: new Date('2026-01-01T00:00:00Z'),
  notAfter: new Date('2027-12-31T00:00:00Z'),
};
const tuesday = (startMinute: number, endMinute: number) => ({
  weekday: 2,
  startMinute,
  endMinute,
});
const iso = (slots: Date[]) => slots.map((s) => s.toISOString().slice(11, 16));

function schedule(patch: Partial<DoctorSchedule>): DoctorSchedule {
  return { workingHours: [], exceptions: [], busy: [], ...patch };
}

describe('computeSlots', () => {
  it('builds a grid inside working hours and keeps the slot within them', () => {
    const slots = computeSlots(
      schedule({ workingHours: [tuesday(9 * 60, 11 * 60)] }),
      [DATE],
      options,
    );
    // 09:00, 09:30, 10:00 за Києвом; 10:30 уже не вміщається до 11:00.
    expect(iso(slots)).toEqual(['07:00', '07:30', '08:00']);
  });

  it('returns nothing on a weekday without working hours', () => {
    const slots = computeSlots(
      schedule({ workingHours: [tuesday(9 * 60, 11 * 60)] }),
      ['2026-12-02'],
      options,
    );
    expect(slots).toEqual([]);
  });

  it('skips slots that overlap busy intervals but allows back-to-back ones', () => {
    const slots = computeSlots(
      schedule({
        workingHours: [tuesday(9 * 60, 13 * 60)],
        busy: [
          {
            startsAt: new Date('2026-12-01T08:00:00Z'),
            endsAt: new Date('2026-12-01T09:00:00Z'),
          },
        ],
      }),
      [DATE],
      options,
    );
    // Зайнято 10:00-11:00 за Києвом: лишаються 09:00, 11:00, 11:30 і 12:00.
    expect(iso(slots)).toEqual(['07:00', '09:00', '09:30', '10:00']);
  });

  it('treats a day-off exception as no working time', () => {
    const slots = computeSlots(
      schedule({
        workingHours: [tuesday(9 * 60, 11 * 60)],
        exceptions: [
          { date: DATE, type: 'CLOSED', startMinute: null, endMinute: null },
        ],
      }),
      [DATE],
      options,
    );
    expect(slots).toEqual([]);
  });

  it('replaces regular hours with exception hours', () => {
    const slots = computeSlots(
      schedule({
        workingHours: [tuesday(9 * 60, 11 * 60)],
        exceptions: [
          {
            date: DATE,
            type: 'WORKING_HOURS',
            startMinute: 14 * 60,
            endMinute: 15 * 60,
          },
        ],
      }),
      [DATE],
      options,
    );
    expect(iso(slots)).toEqual(['12:00']);
  });

  it('skips slots that overlap a closed interval and keeps the grid', () => {
    const slots = computeSlots(
      schedule({
        workingHours: [tuesday(9 * 60, 13 * 60)],
        exceptions: [
          {
            date: DATE,
            type: 'CLOSED',
            startMinute: 10 * 60 + 15,
            endMinute: 11 * 60,
          },
        ],
      }),
      [DATE],
      options,
    );
    // Закрито 10:15-11:00: 09:30 і 10:00 його зачіпають, 11:00 уже ні.
    // Слоти після закриття лишаються на сітці від 09:00, а не від 11:00.
    expect(iso(slots)).toEqual(['07:00', '09:00', '09:30', '10:00']);
  });

  it('closes the whole day even when it has other working hours', () => {
    const slots = computeSlots(
      schedule({
        workingHours: [tuesday(9 * 60, 11 * 60)],
        exceptions: [
          {
            date: DATE,
            type: 'WORKING_HOURS',
            startMinute: 14 * 60,
            endMinute: 16 * 60,
          },
          { date: DATE, type: 'CLOSED', startMinute: null, endMinute: null },
        ],
      }),
      [DATE],
      options,
    );
    expect(slots).toEqual([]);
  });

  it('applies a closed interval on top of other working hours', () => {
    const slots = computeSlots(
      schedule({
        workingHours: [tuesday(9 * 60, 11 * 60)],
        exceptions: [
          {
            date: DATE,
            type: 'WORKING_HOURS',
            startMinute: 14 * 60,
            endMinute: 17 * 60,
          },
          {
            date: DATE,
            type: 'CLOSED',
            startMinute: 15 * 60,
            endMinute: 16 * 60,
          },
        ],
      }),
      [DATE],
      options,
    );
    // Працює 14:00-17:00, закрито 15:00-16:00: лишаються 14:00 і 16:00.
    expect(iso(slots)).toEqual(['12:00', '14:00']);
  });

  it('ignores closures on other dates', () => {
    const slots = computeSlots(
      schedule({
        workingHours: [tuesday(9 * 60, 11 * 60)],
        exceptions: [
          {
            date: '2026-12-02',
            type: 'CLOSED',
            startMinute: null,
            endMinute: null,
          },
        ],
      }),
      [DATE],
      options,
    );
    expect(iso(slots)).toEqual(['07:00', '07:30', '08:00']);
  });

  it('respects the earliest and latest allowed start', () => {
    const slots = computeSlots(
      schedule({ workingHours: [tuesday(9 * 60, 12 * 60)] }),
      [DATE],
      {
        ...options,
        notBefore: new Date('2026-12-01T07:15:00Z'),
        notAfter: new Date('2026-12-01T08:00:00Z'),
      },
    );
    expect(iso(slots)).toEqual(['07:30', '08:00']);
  });
});

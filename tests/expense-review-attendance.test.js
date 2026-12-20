import { describe, it, expect } from 'vitest';
import { localDateKey, localTimeHM, addDaysKey, buildAttendanceIndex, attendanceFor, rosterFor } from '../src/utils/expenseReview/attendance.js';
const iso = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const log = (o) => ({ employeeId: 'e1', location: 'HQ', checkOut: null, project_id: null, project_name: null, ...o });

describe('local dates', () => {
  it('counts an early-morning check-in for its local date', () => {
    expect(localDateKey(iso(2026, 12, 13, 1, 0))).toBe('2026-12-13');
    expect(localTimeHM(iso(2026, 12, 13, 1, 5))).toBe('01:05');
  });
  it('reads shift-request times that carry no zone as local', () => {
    expect(localDateKey('2026-12-13T09:00')).toBe('2026-12-13');
    expect(localTimeHM('2026-12-13T09:00')).toBe('09:00');
  });
  it('returns plain dates unchanged and rejects junk', () => {
    expect(localDateKey('2026-12-13')).toBe('2026-12-13');
    expect(localDateKey('')).toBe('');
    expect(localDateKey('not a date')).toBe('');
    expect(addDaysKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysKey('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('attendanceFor', () => {
  const today = '2026-12-20';
  it('shows an overnight shift on both days', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 13, 20), checkOut: iso(2026, 12, 14, 2), location: 'Site', project_id: 'p1', project_name: 'Sharma Wedding' })]);
    expect(attendanceFor(idx, 'e1', '2026-12-13', { today }).state).toBe('present');
    const d14 = attendanceFor(idx, 'e1', '2026-12-14', { today });
    expect(d14.state).toBe('present');
    expect(d14.segments[0]).toMatchObject({ in: '20:00', out: '02:00', location: 'Site', projectId: 'p1', projectName: 'Sharma Wedding' });
  });
  it('an open log covers each day from check-in up to today and says no check-out once its check-in day is past', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 10, 9, 10) })], { today });
    expect(attendanceFor(idx, 'e1', '2026-12-10', { today }).segments[0]).toMatchObject({ in: '09:10', out: null, noCheckout: true });
    expect(attendanceFor(idx, 'e1', '2026-12-11', { today }).state).toBe('present');
  });
  it('an open log from the 18th is present on 18, 19 and 20 when today is the 20th', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 18, 20) })], { today: '2026-12-20' });
    for (const d of ['2026-12-18', '2026-12-19', '2026-12-20']) expect(attendanceFor(idx, 'e1', d, { today: '2026-12-20' }).state).toBe('present');
  });
  it('an open log stops at the span cap even if today is later', () => {
    const t = '2026-12-25';
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 18, 20) })], { today: t });
    for (const d of ['2026-12-18', '2026-12-19', '2026-12-20']) expect(attendanceFor(idx, 'e1', d, { today: t }).state).toBe('present');
    expect(attendanceFor(idx, 'e1', '2026-12-21', { today: t }).state).not.toBe('present');
  });
  it('an open log checked in today covers only today', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 20, 9) })], { today });
    expect(attendanceFor(idx, 'e1', '2026-12-21', { today }).state).not.toBe('present');
    expect(attendanceFor(idx, 'e1', '2026-12-19', { today }).state).not.toBe('present');
  });
  it('a check-out earlier than the check-in covers only the check-in day', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 18, 20), checkOut: iso(2026, 12, 17, 8) })], { today });
    expect(attendanceFor(idx, 'e1', '2026-12-18', { today }).state).toBe('present');
    expect(attendanceFor(idx, 'e1', '2026-12-19', { today }).state).not.toBe('present');
  });
  it('an open log today is not "no check-out"', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 20, 9) })]);
    expect(attendanceFor(idx, 'e1', today, { today }).segments[0].noCheckout).toBe(false);
  });
  it('flags auto-closed and corrected logs', () => {
    const idx = buildAttendanceIndex([
      log({ checkIn: iso(2026, 12, 12, 9), checkOut: iso(2026, 12, 12, 18), autoClosed: true }),
      log({ checkIn: '2026-12-12T19:00', checkOut: '2026-12-12T21:00', source: 'SR' }),
    ]);
    const segs = attendanceFor(idx, 'e1', '2026-12-12', { today }).segments;
    expect(segs.map((s) => [s.autoClosed, s.corrected])).toEqual([[true, false], [false, true]]);
  });
  it('separates "never uses attendance" from "missed this day"', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 10, 1, 9), checkOut: iso(2026, 10, 1, 18) }), log({ employeeId: 'e2', checkIn: iso(2026, 12, 1, 9), checkOut: iso(2026, 12, 1, 18) })]);
    expect(attendanceFor(idx, 'e1', '2026-12-13', { today }).state).toBe('not-used'); // last check-in 73 days earlier
    expect(attendanceFor(idx, 'e2', '2026-12-13', { today }).state).toBe('none');
  });
  it('company-off and unlinked come first', () => {
    const idx = buildAttendanceIndex([log({ checkIn: iso(2026, 12, 13, 9), checkOut: iso(2026, 12, 13, 18) })]);
    expect(attendanceFor(idx, 'e1', '2026-12-13', { today, companyUsesAttendance: false }).state).toBe('company-off');
    expect(attendanceFor(idx, null, '2026-12-13', { today }).state).toBe('unlinked');
    expect(buildAttendanceIndex([]).hasAny).toBe(false);
  });
  it('survives bad data: check-out before check-in, and very long spans', () => {
    const idx = buildAttendanceIndex([
      log({ checkIn: iso(2026, 12, 5, 9), checkOut: iso(2026, 12, 4, 9) }),
      log({ employeeId: 'e3', checkIn: iso(2026, 11, 1, 9), checkOut: iso(2026, 12, 1, 9) }),
    ]);
    expect(attendanceFor(idx, 'e1', '2026-12-05', { today }).state).toBe('present');
    expect(attendanceFor(idx, 'e1', '2026-12-04', { today }).state).not.toBe('present');
    expect(attendanceFor(idx, 'e3', '2026-11-03', { today }).state).toBe('present'); // inside the 3-day cap
    expect(attendanceFor(idx, 'e3', '2026-11-04', { today }).state).not.toBe('present');
  });
  it('rosterFor lists who was on site at one project that day', () => {
    const idx = buildAttendanceIndex([
      log({ employeeId: 'a', checkIn: iso(2026, 12, 13, 9), checkOut: iso(2026, 12, 13, 21), location: 'Site', project_id: 'p1' }),
      log({ employeeId: 'b', checkIn: iso(2026, 12, 13, 8), checkOut: iso(2026, 12, 13, 17), location: 'HQ' }),
    ]);
    expect(rosterFor(idx, '2026-12-13', { today }).map((s) => s.employeeId)).toEqual(['b', 'a']);
    expect(rosterFor(idx, '2026-12-13', { projectId: 'p1', today }).map((s) => s.employeeId)).toEqual(['a']);
  });
});

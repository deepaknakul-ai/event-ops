import { describe, it, expect } from 'vitest';
import { shiftTimesError, overlappingLogs, planShiftApproval, shiftLogId } from '../src/utils/shiftApproval.js';

// A shift request corrects "a missed or wrong attendance". Approving it used to
// ADD a second time log beside the wrong one, so the day was paid twice.
const sr = { id: 's1', employeeId: 'e1', startTime: '2026-06-20T09:00', endTime: '2026-06-20T18:00', location: 'HQ', status: 'Pending' };
const log = (id, checkIn, checkOut, extra = {}) => ({ id, employeeId: 'e1', checkIn, checkOut, ...extra });
const opts = { now: '2026-06-21T10:00:00.000Z', by: 'admin1' };

describe('shiftTimesError', () => {
  it('accepts an end after the start', () => {
    expect(shiftTimesError(sr)).toBe('');
  });

  it('refuses an end at or before the start', () => {
    expect(shiftTimesError({ startTime: '2026-06-20T18:00', endTime: '2026-06-20T09:00' })).toMatch(/after/i);
    expect(shiftTimesError({ startTime: '2026-06-20T09:00', endTime: '2026-06-20T09:00' })).toMatch(/after/i);
  });

  it('refuses missing or unreadable times', () => {
    expect(shiftTimesError({ startTime: '', endTime: '2026-06-20T09:00' })).toMatch(/required/i);
    expect(shiftTimesError({ startTime: 'x', endTime: 'y' })).toMatch(/required/i);
  });

  it('refuses a shift longer than a day', () => {
    expect(shiftTimesError({ startTime: '2026-06-20T09:00', endTime: '2026-06-22T09:00' })).toMatch(/24 hours/i);
  });
});

describe('overlappingLogs', () => {
  it('finds the employee\'s log that covers the same time', () => {
    const logs = [log('a', '2026-06-20T09:00', '2026-06-20T23:00'), log('b', '2026-06-19T09:00', '2026-06-19T18:00'), log('c', '2026-06-20T09:00', '2026-06-20T23:00', { employeeId: 'e2' })];
    expect(overlappingLogs(logs, sr).map((l) => l.id)).toEqual(['a']);
  });

  it('counts a log that was never checked out', () => {
    expect(overlappingLogs([log('a', '2026-06-20T08:30', null)], sr).map((l) => l.id)).toEqual(['a']);
    expect(overlappingLogs([log('old', '2026-06-10T08:30', null)], sr)).toEqual([]);
  });

  it('does not count a shift that only touches the edge', () => {
    expect(overlappingLogs([log('a', '2026-06-20T18:00', '2026-06-20T22:00'), log('b', '2026-06-20T05:00', '2026-06-20T09:00')], sr)).toEqual([]);
  });

  it('does not count the log this same request made earlier', () => {
    expect(overlappingLogs([log('sr_s1', '2026-06-20T09:00', '2026-06-20T18:00', { sourceShiftRequestId: 's1' })], sr)).toEqual([]);
  });

  it('returns them earliest first', () => {
    const logs = [log('late', '2026-06-20T14:00', '2026-06-20T19:00'), log('early', '2026-06-20T08:00', '2026-06-20T12:00')];
    expect(overlappingLogs(logs, sr).map((l) => l.id)).toEqual(['early', 'late']);
  });
});

describe('planShiftApproval', () => {
  it('adds one attendance record, under a fixed id, when nothing overlaps', () => {
    const plan = planShiftApproval(sr, [], opts);
    expect(plan.update).toBeNull();
    expect(plan.remove).toEqual([]);
    expect(plan.question).toBe('');
    expect(plan.create.id).toBe('sr_s1');
    expect(plan.create.id).toBe(shiftLogId('s1'));
    expect(plan.create.data).toMatchObject({ employeeId: 'e1', checkIn: '2026-06-20T09:00', checkOut: '2026-06-20T18:00', source: 'SR', sourceShiftRequestId: 's1', adminAdjustedBy: 'admin1' });
  });

  it('corrects the wrong record in place instead of adding a second one', () => {
    const wrong = log('a', '2026-06-20T09:00', '2026-06-20T23:00', { gpsCheckIn: { lat: 1 }, location: 'Site' });
    const plan = planShiftApproval(sr, [wrong], opts);
    expect(plan.create).toBeNull();
    expect(plan.remove).toEqual([]);
    expect(plan.update.id).toBe('a');
    expect(plan.update.data).toEqual({
      checkIn: '2026-06-20T09:00', checkOut: '2026-06-20T18:00', source: 'SR', sourceShiftRequestId: 's1',
      originalCheckIn: '2026-06-20T09:00', originalCheckOut: '2026-06-20T23:00', autoClosed: false,
      adminAdjustedBy: 'admin1', adminAdjustedAt: '2026-06-21T10:00:00.000Z',
    });
  });

  it('asks before replacing, naming the hours', () => {
    const plan = planShiftApproval(sr, [log('a', '2026-06-20T09:00', '2026-06-20T23:00')], opts);
    expect(plan.question).toContain('14.0 h');
    expect(plan.question).toContain('9.0 h');
    expect(plan.question).toMatch(/replace/i);
  });

  it('keeps the first times ever recorded when a record is corrected twice', () => {
    const corrected = log('a', '2026-06-20T09:00', '2026-06-20T20:00', { originalCheckIn: '2026-06-20T09:05', originalCheckOut: '2026-06-20T23:00', sourceShiftRequestId: 's0' });
    const plan = planShiftApproval(sr, [corrected], opts);
    expect(plan.update.data.originalCheckIn).toBe('2026-06-20T09:05');
    expect(plan.update.data.originalCheckOut).toBe('2026-06-20T23:00');
  });

  it('keeps one record when several overlap: the first is corrected, the rest removed', () => {
    const plan = planShiftApproval(sr, [log('late', '2026-06-20T14:00', '2026-06-20T19:00'), log('early', '2026-06-20T08:00', '2026-06-20T12:00')], opts);
    expect(plan.update.id).toBe('early');
    expect(plan.remove.map((l) => l.id)).toEqual(['late']);
    expect(plan.question).toContain('2 attendance records');
  });

  it('one day is then paid once: 9 hours, not 23', () => {
    const wrong = log('a', '2026-06-20T09:00', '2026-06-20T23:00');
    const plan = planShiftApproval(sr, [wrong], opts);
    const after = [{ ...wrong, ...plan.update.data }];
    const hours = after.reduce((s, l) => s + (new Date(l.checkOut) - new Date(l.checkIn)) / 3600000, 0);
    expect(hours).toBe(9);
  });
});

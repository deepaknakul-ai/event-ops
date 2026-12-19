// Approving a shift request (HR > Attendance). A request corrects "a missed or
// wrong attendance". Approval used to ADD a time log beside the wrong one, so
// payroll paid the same day twice. Pure functions; the page does the writes.

const HOUR = 3600000;
const time = (v) => { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : NaN; };
const hours = (a, b) => ((time(b) - time(a)) / HOUR).toFixed(1);
const clock = (v) => { const d = new Date(v); return Number.isFinite(d.getTime()) ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '?'; };

/** Why these shift times cannot be used, or '' when they can. */
export const shiftTimesError = ({ startTime, endTime } = {}) => {
  const a = time(startTime); const b = time(endTime);
  if (!startTime || !endTime || Number.isNaN(a) || Number.isNaN(b)) return 'Start and end time are required.';
  if (b <= a) return 'End time must be after the start time.';
  if (b - a > 24 * HOUR) return 'A shift cannot be longer than 24 hours. Check the dates.';
  return '';
};

/** One fixed attendance-record id per request: approving twice cannot add two. */
export const shiftLogId = (shiftRequestId) => `sr_${shiftRequestId}`;

/**
 * The employee's attendance records that cover any of the requested time,
 * earliest first. A record never checked out is taken to run for a day. The
 * record this same request made earlier does not count.
 */
export const overlappingLogs = (timeLogs, sr) => {
  const start = time(sr.startTime); const end = time(sr.endTime);
  return (timeLogs || [])
    .filter((l) => {
      if (!l || l.employeeId !== sr.employeeId || l.sourceShiftRequestId === sr.id) return false;
      const a = time(l.checkIn);
      if (Number.isNaN(a)) return false;
      const b = l.checkOut ? time(l.checkOut) : a + 24 * HOUR;
      return a < end && start < b;
    })
    .sort((x, y) => time(x.checkIn) - time(y.checkIn));
};

/**
 * What approving the request must write:
 *   create  { id, data }  a new attendance record (nothing overlapped), or null
 *   update  { id, data }  the wrong record corrected in place, or null
 *   remove  [log]         further overlapping records, which cannot also stand
 *   question              what to ask the approver first ('' = nothing to ask)
 * The corrected record keeps its id, GPS and project, and remembers the times
 * first recorded (originalCheckIn / originalCheckOut).
 */
export const planShiftApproval = (sr, timeLogs, { now, by }) => {
  const overlap = overlappingLogs(timeLogs, sr);
  const stamp = { source: 'SR', sourceShiftRequestId: sr.id, adminAdjustedBy: by, adminAdjustedAt: now };
  if (overlap.length === 0) {
    return {
      create: {
        id: shiftLogId(sr.id),
        data: {
          employeeId: sr.employeeId,
          checkIn: sr.startTime,
          checkOut: sr.endTime || null,
          location: sr.location || 'HQ',
          project_id: sr.project_id || null,
          project_name: sr.project_name || null,
          geofenceVerified: null,
          geoPenaltyMinutes: 0,
          autoClosed: false,
          lateMinutes: 0,
          gpsCheckIn: null,
          gpsCheckOut: null,
          created_at: now,
          ...stamp,
        },
      },
      update: null,
      remove: [],
      question: '',
    };
  }
  const [first, ...rest] = overlap;
  const describe = (l) => `${clock(l.checkIn)}–${l.checkOut ? clock(l.checkOut) : 'not checked out'}${l.checkOut ? ` (${hours(l.checkIn, l.checkOut)} h)` : ''}`;
  const existing = overlap.length === 1
    ? `an attendance record for this time: ${describe(first)}`
    : `${overlap.length} attendance records for this time: ${overlap.map(describe).join(', ')}`;
  return {
    create: null,
    update: {
      id: first.id,
      data: {
        checkIn: sr.startTime,
        checkOut: sr.endTime,
        originalCheckIn: first.originalCheckIn != null ? first.originalCheckIn : first.checkIn,
        originalCheckOut: first.originalCheckOut !== undefined ? first.originalCheckOut : (first.checkOut || null),
        autoClosed: false,
        ...stamp,
      },
    },
    remove: rest,
    question: `This employee already has ${existing}. Approving will replace ${overlap.length === 1 ? 'it' : 'them'} with ${clock(sr.startTime)}–${clock(sr.endTime)} (${hours(sr.startTime, sr.endTime)} h), so the time is paid once. Replace?`,
  };
};

// Attendance lookup for expense approval review. Pure module: no React, no Firebase.
// Time logs hold UTC ISO strings, except shift-request logs ('2026-12-13T09:00'),
// which carry no zone and parse as local time. All days here are LOCAL days.

export const NOT_USED_WINDOW_DAYS = 60;
export const MAX_LOG_SPAN_DAYS = 3;

const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');

const toDate = (value) => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function localDateKey(value) {
  if (typeof value === 'string' && PLAIN_DATE.test(value)) return value;
  const d = toDate(value);
  if (!d) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function localTimeHM(value) {
  if (typeof value === 'string' && PLAIN_DATE.test(value)) return '';
  const d = toDate(value);
  if (!d) return '';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function addDaysKey(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return localDateKey(new Date(y, m - 1, d + n));
}

const push = (map, key, item) => {
  const list = map.get(key);
  if (list) list.push(item); else map.set(key, [item]);
};

export function buildAttendanceIndex(timeLogs, opts = {}) {
  const today = (opts && opts.today) || localDateKey(new Date());
  const byEmpDay = new Map();
  const byDate = new Map();
  const checkInDays = new Map();
  let hasAny = false;

  (timeLogs || []).forEach((log) => {
    const inKey = localDateKey(log.checkIn);
    if (!inKey || !log.employeeId) return;
    hasAny = true;
    const outKey = log.checkOut ? localDateKey(log.checkOut) : '';
    const closed = outKey && outKey >= inKey;
    // An open log covers every day from check-in up to today (capped at the span limit).
    const capKey = addDaysKey(inKey, MAX_LOG_SPAN_DAYS - 1);
    const openEnd = today < capKey ? today : capKey;
    // A check-out before the check-in is bad data: cover the check-in day only.
    const lastKey = closed ? outKey : (log.checkOut ? inKey : openEnd);

    if (!checkInDays.has(log.employeeId)) checkInDays.set(log.employeeId, new Set());
    checkInDays.get(log.employeeId).add(inKey);

    const segment = {
      employeeId: log.employeeId,
      in: localTimeHM(log.checkIn),
      out: log.checkOut ? (localTimeHM(log.checkOut) || null) : null,
      checkInDay: inKey,
      location: log.location || '',
      projectId: log.project_id || null,
      projectName: log.project_name || null,
      autoClosed: log.autoClosed === true,
      corrected: log.adminAdjusted === true || log.source === 'SR',
    };

    for (let i = 0, day = inKey; i < MAX_LOG_SPAN_DAYS && day <= lastKey; i++, day = addDaysKey(day, 1)) {
      push(byEmpDay, `${log.employeeId}|${day}`, segment);
      push(byDate, day, segment);
    }
  });

  const daysByEmp = new Map();
  checkInDays.forEach((set, emp) => daysByEmp.set(emp, [...set].sort()));
  return { hasAny, byEmpDay, byDate, daysByEmp };
}

const bySegmentStart = (a, b) => a.in.localeCompare(b.in);

// Copy a stored segment into the public shape, deciding noCheckout against `today`.
const toSegment = ({ checkInDay, ...seg }, today) => ({
  ...seg,
  noCheckout: !seg.out && checkInDay < today,
});

const todayKey = (opts) => (opts && opts.today) || localDateKey(new Date());

export function attendanceFor(index, employeeId, ymd, opts = {}) {
  if (opts.companyUsesAttendance === false) return { state: 'company-off', segments: [] };
  if (!employeeId) return { state: 'unlinked', segments: [] };
  const today = todayKey(opts);
  const segments = (index.byEmpDay.get(`${employeeId}|${ymd}`) || [])
    .map((s) => toSegment(s, today))
    .sort(bySegmentStart);
  if (segments.length) return { state: 'present', segments };
  const from = addDaysKey(ymd, -NOT_USED_WINDOW_DAYS);
  const days = index.daysByEmp.get(employeeId) || [];
  const usedRecently = days.some((d) => d >= from && d <= ymd);
  return { state: usedRecently ? 'none' : 'not-used', segments: [] };
}

export function rosterFor(index, ymd, opts = {}) {
  const today = todayKey(opts);
  return (index.byDate.get(ymd) || [])
    .filter((s) => !opts.projectId || (s.location === 'Site' && s.projectId === opts.projectId))
    .map((s) => toSegment(s, today))
    .sort(bySegmentStart);
}

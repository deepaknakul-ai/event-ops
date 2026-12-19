/**
 * GST return periods. A GST return is filed for one month, or one quarter for
 * small taxpayers, never for a whole financial year. Pure and testable.
 *
 * A period value is 'M:YYYY-MM' (month) or 'Q:YYYY-MM' (quarter, by its first
 * month). '' means the whole financial year, which is for viewing only.
 */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (n) => String(n).padStart(2, '0');
// Calendar month number counted from year 0, so months can be compared and added.
const monthIndex = (yyyyMm) => Number(yyyyMm.slice(0, 4)) * 12 + Number(yyyyMm.slice(5, 7)) - 1;
const fromIndex = (index) => ({ year: Math.floor(index / 12), month: (index % 12) + 1 });

const parse = (period) => {
  const m = /^([MQ]):(\d{4}-\d{2})$/.exec(String(period || ''));
  if (!m) return null;
  const first = monthIndex(m[2]);
  return { first, last: first + (m[1] === 'Q' ? 2 : 0), quarter: m[1] === 'Q' };
};

/** The months and quarters of a financial year such as '2026-27'. */
export const getGstPeriodOptions = (fy) => {
  const startYear = Number(String(fy || '').slice(0, 4));
  if (!startYear) return [];
  const april = startYear * 12 + 3;
  const months = Array.from({ length: 12 }, (_, i) => {
    const { year, month } = fromIndex(april + i);
    return { value: `M:${year}-${pad(month)}`, label: `${MONTHS[month - 1]} ${year}`, kind: 'month' };
  });
  const quarters = Array.from({ length: 4 }, (_, i) => {
    const a = fromIndex(april + i * 3);
    const b = fromIndex(april + i * 3 + 2);
    return { value: `Q:${a.year}-${pad(a.month)}`, label: `${MONTHS[a.month - 1].slice(0, 3)} - ${MONTHS[b.month - 1].slice(0, 3)} ${b.year}`, kind: 'quarter' };
  });
  return [...months, ...quarters];
};

/** Is this date ('YYYY-MM-DD...') inside the period? The whole year takes every date. */
export const inGstPeriod = (dateStr, period) => {
  const range = parse(period);
  if (!range) return true;
  const ym = String(dateStr || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(ym)) return false;
  const at = monthIndex(ym);
  return at >= range.first && at <= range.last;
};

/** Return period in the portal's MMYYYY form. A quarter is filed under its last month. '' for a whole year. */
export const gstReturnPeriod = (period) => {
  const range = parse(period);
  if (!range) return '';
  const { year, month } = fromIndex(range.last);
  return `${pad(month)}${year}`;
};

export const gstPeriodLabel = (period) => {
  const range = parse(period);
  if (!range) return 'Whole year';
  const a = fromIndex(range.first);
  const b = fromIndex(range.last);
  return range.quarter ? `${MONTHS[a.month - 1].slice(0, 3)} - ${MONTHS[b.month - 1].slice(0, 3)} ${b.year}` : `${MONTHS[a.month - 1]} ${a.year}`;
};

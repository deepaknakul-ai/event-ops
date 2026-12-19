/**
 * A stored GST rate, read safely.
 *
 * 0% is a real rate (exempt goods, an unregistered vendor), so it must be kept.
 * `rate || 18` turns it into 18% and silently adds GST that was never charged.
 * Only a rate that is missing or unreadable falls back to the default.
 */
export const gstRateOr = (value, fallback = 18) => {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

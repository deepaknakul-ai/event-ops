// What happens when an employee checks out of a shift. ONE set of rules for
// every screen that can check out (Dashboard and HR Portal). They used to live
// only in the Dashboard, so a check-out from the HR Portal skipped the
// max-shift block and the late / night flags, and payroll paid a shift left
// open for days in full.
import { getLogHours } from './helpers.js';

// A checkout before this hour counts as "night" too: 02:00 is later than 22:00.
const MORNING_CUTOFF_HOUR = 5;

/**
 * @param {{shift:object, now:string, settings:object}} input  settings = HR settings (hqSettings)
 * @returns {{action:'save'|'reason'|'block', message:string, hours:number, flags:object}}
 *   save    write the check-out with `flags`
 *   reason  ask for a reason first, then write it with `flags` (flagged for review)
 *   block   refuse; an administrator has to close the shift
 */
export const decideCheckout = ({ shift, now, settings = {} }) => {
  const hours = getLogHours({ ...shift, checkOut: now });
  const maxHours = Number(settings.maxShiftHours) || 0;
  const nightFrom = settings.suspiciousCheckoutHour != null ? Number(settings.suspiciousCheckoutHour) : 22;
  const checkoutHour = new Date(now).getHours();
  const overMax = maxHours > 0 && hours > maxHours;
  const night = checkoutHour >= nightFrom || checkoutHour < MORNING_CUTOFF_HOUR;
  const flags = {
    lateCheckout: overMax,
    lateCheckoutHours: overMax ? Math.round(hours * 10) / 10 : null,
    suspiciousNightCheckout: night,
    checkoutHour,
  };
  if (overMax && settings.enforceMaxShift) {
    return { action: 'block', message: `Checkout blocked — shift exceeds ${maxHours}h limit. Contact your administrator to close this shift.`, hours, flags };
  }
  if ((overMax && settings.requireLateReason) || night) return { action: 'reason', message: '', hours, flags };
  return { action: 'save', message: '', hours, flags };
};

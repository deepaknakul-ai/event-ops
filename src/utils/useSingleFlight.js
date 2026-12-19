import { useCallback, useRef, useState } from 'react';
import { createSingleFlight } from './singleFlight';

/**
 * [saving, run] for a form: wrap the save in run(), and disable the button
 * while `saving` is true. See singleFlight.js for why the lock is not state.
 */
export const useSingleFlight = () => {
  const flight = useRef(null);
  if (!flight.current) flight.current = createSingleFlight();
  const [saving, setSaving] = useState(false);
  const run = useCallback((fn) => flight.current(async () => {
    setSaving(true);
    try {
      return await fn();
    } finally {
      setSaving(false);
    }
  }), []);
  return [saving, run];
};

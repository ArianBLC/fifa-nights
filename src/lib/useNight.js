import { useEffect, useState } from 'react';
import { nextNight } from '../data/model.js';
import { nightState } from './night.js';

/** The night state of data/next-night.json, re-checked every minute (so it flips at midnight). */
export function useNightState() {
  const [state, setState] = useState(() => nightState(nextNight.date));
  useEffect(() => {
    const id = setInterval(() => setState(nightState(nextNight.date)), 60000);
    return () => clearInterval(id);
  }, []);
  return state;
}

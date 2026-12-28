import type { Network } from '../engine';
import { parseJson, serialise } from './schema';

export type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;

export const KEY = 'whenabouts.v1';
export const REJECTED_KEY = 'whenabouts.v1.rejected';

export function load(storage: KeyValue): { network: Network; warning: string | null } {
  const empty = { events: [], clocks: [], statements: [] };
  try {
    const saved = storage.getItem(KEY);
    if (saved === null) return { network: empty, warning: null };
    const result = parseJson(saved);
    if (result.ok) return { network: result.network, warning: null };
    // Keep the unreadable copy so that the next save does not destroy it.
    storage.setItem(REJECTED_KEY, saved);
    return { network: empty, warning: `Saved data could not be read (${result.error}) A backup copy was kept.` };
  } catch {
    return { network: empty, warning: 'Browser storage is unavailable; changes will not be saved.' };
  }
}

export function save(storage: KeyValue, network: Network): string | null {
  try {
    storage.setItem(KEY, serialise(network));
    return null;
  } catch {
    return 'Changes could not be saved in this browser.';
  }
}

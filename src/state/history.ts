import type { Network } from '../engine';

export const HISTORY_LIMIT = 100;

export interface Entry {
  network: Network;
  label: string;
}

export interface History {
  past: Entry[];
  future: Entry[];
}

export const emptyHistory: History = { past: [], future: [] };

export function record({ past }: History, previous: Network, label: string): History {
  return { past: [...past, { network: previous, label }].slice(-HISTORY_LIMIT), future: [] };
}

export function stepBack({ past, future }: History, current: Network) {
  const entry = past.at(-1);
  if (!entry) return null;
  return {
    network: entry.network,
    label: entry.label,
    history: { past: past.slice(0, -1), future: [...future, { network: current, label: entry.label }] },
  };
}

export function stepForward({ past, future }: History, current: Network) {
  const entry = future.at(-1);
  if (!entry) return null;
  return {
    network: entry.network,
    label: entry.label,
    history: { past: [...past, { network: current, label: entry.label }], future: future.slice(0, -1) },
  };
}

// What a case with clock resets means, in the checker's own terms.
// Imports nothing from the application.
import type { Rate, Relation } from '../meaning';

export interface Reset {
  id: string;
  /** The event at which the clock was reset. */
  event: string;
  /** How much the clock may drift from this reset on. */
  rate?: Rate;
}

/** Absent: before the first reset. A reset id: from it until the next. Null: nobody knows. */
interface Part {
  epoch?: string | null;
}

export type ResetRelation =
  | Exclude<Relation, { kind: 'reading' } | { kind: 'offset' } | { kind: 'calibration' }>
  | { kind: 'within'; event: string; min: number | null; max: number | null }
  | (Extract<Relation, { kind: 'reading' }> & Part)
  | (Omit<Extract<Relation, { kind: 'offset' }>, 'at'> & Part & { at?: number | 'start' | 'end' })
  | (Extract<Relation, { kind: 'calibration' }> & Part);

export interface ResetStatement {
  id: string;
  relation: ResetRelation;
  enabled: boolean;
}

export interface ResetCase {
  events: string[];
  clocks: string[];
  /** Drift of each clock before its first reset. */
  rates?: Record<string, Rate>;
  /** Earliest first. */
  resets?: Record<string, Reset[]>;
  statements: ResetStatement[];
}

export interface Window {
  status: string;
  min: number | null;
  max: number | null;
}

/** Everything compared between the application, the second solver and the search. */
export interface Answer {
  windows: Record<string, Window>;
  /** Keyed "a>b": t(b) - t(a). */
  gaps: Record<string, Window>;
  /** What to add to readings, for each part of a clock that does not drift. */
  corrections: Record<string, Window>;
  /** Parts of clocks whose own statements cannot all be true. */
  clashing: string[];
  /** Statements not used because of a clash at a reset. */
  withheld: string[];
  /** Ties set aside: "r1 before", "r1 after" or "r1 order". */
  setAside: string[];
  /** Events in a group with a contradiction. */
  conflicted: string[];
  /** Statements whose side of a reset is not known. */
  unassigned: string[];
}

export type Subject = (c: ResetCase) => Answer;

/** The name of one part of a clock's history: the clock, or the clock from a reset on. */
export const partKey = (clock: string, epoch: string | null | undefined) => (epoch ? `${clock}@${epoch}` : clock);

export interface Epoch {
  key: string;
  clock: string;
  rate: Rate | null;
  begin: Reset | null;
  end: Reset | null;
}

export function epochsOf(c: ResetCase, clock: string): Epoch[] {
  const resets = c.resets?.[clock] ?? [];
  return [null, ...resets].map((begin, i) => ({
    key: partKey(clock, begin?.id),
    clock,
    rate: (begin ? begin.rate : c.rates?.[clock]) ?? null,
    begin,
    end: resets[i] ?? null,
  }));
}

export const allEpochs = (c: ResetCase) => c.clocks.flatMap((clock) => epochsOf(c, clock));

export const clockOfStatement = ({ relation }: ResetStatement) => ('clock' in relation ? relation.clock : null);

export const epochOfStatement = ({ relation }: ResetStatement) =>
  'clock' in relation ? partKey(relation.clock, relation.epoch) : null;

export const unassigned = ({ relation }: ResetStatement) => 'clock' in relation && relation.epoch === null;

/** A reading of the moment of a reset, by the part of the clock on either side of it. */
export function displayOf(c: ResetCase, { relation }: ResetStatement): { reset: Reset; side: 'before' | 'after' } | null {
  if (relation.kind !== 'reading' || relation.epoch === null) return null;
  const epoch = epochsOf(c, relation.clock).find((e) => e.key === partKey(relation.clock, relation.epoch));
  if (epoch?.begin?.event === relation.event) return { reset: epoch.begin, side: 'after' };
  if (epoch?.end?.event === relation.event) return { reset: epoch.end, side: 'before' };
  return null;
}

/** The true time of an event as far as it is stated outright, by `at` and `within`. */
export function statedTime(c: ResetCase, event: string, used: ReadonlySet<string>): { min: number; max: number; ids: string[] } {
  let min = -Infinity;
  let max = Infinity;
  const ids: string[] = [];
  for (const { id, enabled, relation: r } of c.statements) {
    if (!enabled || !used.has(id) || (r.kind !== 'at' && r.kind !== 'within') || r.event !== event) continue;
    min = Math.max(min, (r.kind === 'at' ? r.time : r.min) ?? -Infinity);
    max = Math.min(max, (r.kind === 'at' ? r.time : r.max) ?? Infinity);
    ids.push(id);
  }
  return { min, max, ids };
}

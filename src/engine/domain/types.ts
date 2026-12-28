export type EventId = string;
export type StatementId = string;

/** The graph node that stands for absolute time zero. Not a valid event id. */
export const ORIGIN = '@origin';

/** Largest magnitude, in minutes, accepted for any time or offset. */
export const MAX_MINUTES = 1_000_000_000;

export interface TimelineEvent {
  id: EventId;
  name: string;
}

export type ClockId = string;

/** The most a clock gains or loses, in proportion to the true time that passes. */
export interface DriftRate {
  seconds: number;
  per: 'hour' | 'day' | 'week';
}

export type ResetId = string;

/** A moment at which a clock was reset or put right. From then on it is out by something else. */
export interface Reset {
  id: ResetId;
  /** The event that is the moment it happened. */
  event: EventId;
  /** How much the clock may drift from then on. Absent if it keeps steady time. */
  drift?: DriftRate;
  reason?: string;
}

/** Everything known about a clock is a statement, apart from how much it may drift and when it was reset. */
export interface Clock {
  id: ClockId;
  name: string;
  /** Absent for a clock that is always out by the same amount. Applies up to the first reset. */
  drift?: DriftRate;
  /** Earliest first. */
  resets?: Reset[];
}

export type Relation =
  | { kind: 'before'; first: EventId; second: EventId }
  | { kind: 'after'; subject: EventId; reference: EventId }
  | { kind: 'exactly'; reference: EventId; target: EventId; minutes: number }
  | { kind: 'between'; reference: EventId; target: EventId; min: number; max: number }
  | { kind: 'difference'; reference: EventId; target: EventId; min: number | null; max: number | null }
  | { kind: 'at'; event: EventId; time: number }
  /** The true time of the event is between min and max, null meaning unbounded. */
  | { kind: 'within'; event: EventId; min: number | null; max: number | null }
  /** The clock showed `shown` for the event; the display hid up to `early` below and `late` above. */
  | ({ kind: 'reading'; event: EventId; shown: number; early: number; late: number } & OfClock)
  /**
   * Minutes the clock is ahead of the truth: fast is positive, slow negative.
   * True at the time `at`, or throughout if there is none. 'start' and 'end' are
   * the moments of the resets that began and ended this part of the clock.
   */
  | ({ kind: 'offset'; min: number | null; max: number | null; at?: number | 'start' | 'end' } & OfClock)
  /** The clock showed `shown` when the true time was between min and max. */
  | ({ kind: 'calibration'; shown: number; early: number; late: number; min: number; max: number } & OfClock);

/** Which clock a statement is about, and for a clock that was reset, which part of its history. */
export interface OfClock {
  clock: ClockId;
  /** The reset this followed. Absent before the first. Null where that is not known, so it is not used. */
  epoch?: ResetId | null;
}

export type RelationKind = Relation['kind'];

export interface Statement {
  id: StatementId;
  /** The user's own wording, or text generated from the relation if they gave none. */
  description: string;
  relation: Relation;
  enabled: boolean;
  /** 'drag' marks assumptions created by committing a drag on the timeline. */
  origin: 'user' | 'drag';
  /** The user wrote the description, so it is never rewritten, even if it matches the generated text. */
  typed?: true;
}

export interface Network {
  events: TimelineEvent[];
  clocks: Clock[];
  statements: Statement[];
}

/** min <= t(target) - t(reference) <= max, null meaning unbounded. */
export interface NormalForm {
  reference: EventId;
  target: EventId;
  min: number | null;
  max: number | null;
}

export interface Bounds {
  min: number | null;
  max: number | null;
}

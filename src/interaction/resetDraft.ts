// What the reset form holds, what it saves and what it says it will save.
import {
  DRIFT_PERIODS,
  formatTime,
  MAX_MINUTES,
  rateError,
  toMinutes,
  type ClockId,
  type DriftRate,
  type Network,
  type ResetId,
} from '../engine';
import { factStatements, type FactName, type ResetFacts } from './resets';

/** A day and a time of day, as typed. */
export interface Moment {
  day: string;
  time: string;
}

export interface ResetDraft {
  /** Whether the clock was set from something that can be trusted, which alone says how right it then was. */
  what: 'trusted' | 'unchecked';
  whenKind: 'unknown' | 'exactly' | 'between';
  from: Moment;
  to: Moment;
  /** A blank time means not known. */
  showed: Moment;
  setTo: Moment;
  within: string;
  reason: string;
  drifts: boolean;
  seconds: string;
  per: DriftRate['per'];
}

const blankMoment: Moment = { day: '1', time: '' };

export const emptyResetDraft: ResetDraft = {
  what: 'unchecked',
  whenKind: 'unknown',
  from: blankMoment,
  to: blankMoment,
  showed: blankMoment,
  setTo: blankMoment,
  within: '',
  reason: '',
  drifts: false,
  seconds: '',
  per: DRIFT_PERIODS[1]!,
};

/** A new part starts with the drift of the one it splits, which is the same hardware. */
export const carryingDrift = (draft: ResetDraft, drift: DriftRate | undefined): ResetDraft =>
  drift ? { ...draft, drifts: true, seconds: String(drift.seconds), per: drift.per } : draft;

export type ResetField = 'from' | 'to' | 'showed' | 'setTo' | 'within' | 'seconds';
export type ResetErrors = Partial<Record<ResetField, string>>;

const WHOLE = /^\s*\d+\s*$/;
const BAD_TIME = 'Give a whole day number and a time as HH:MM on the 24-hour clock.';

function minutes({ day, time }: Moment): number | null {
  if (!WHOLE.test(day)) return null;
  const total = toMinutes(Number(day), time);
  return total !== null && Math.abs(total) <= MAX_MINUTES ? total : null;
}

export function readResetDraft(draft: ResetDraft): { facts: ResetFacts; drift: DriftRate | null; errors: ResetErrors } {
  const errors: ResetErrors = {};
  const read = (field: 'from' | 'to' | 'showed' | 'setTo') => {
    const value = minutes(draft[field]);
    if (value === null) errors[field] = BAD_TIME;
    return value;
  };
  const optional = (field: 'showed' | 'setTo') => (draft[field].time.trim() === '' ? null : read(field));

  let when: ResetFacts['when'] = null;
  if (draft.whenKind !== 'unknown') {
    const min = read('from');
    const max = draft.whenKind === 'exactly' ? min : read('to');
    if (min !== null && max !== null) {
      if (min > max) errors.to = 'The reset cannot end before it starts.';
      else when = { min, max };
    }
  }
  let within: number | null = null;
  if (draft.what === 'trusted') {
    if (WHOLE.test(draft.within)) within = Number(draft.within);
    else errors.within = 'Say how close it was set, in whole minutes, 0 or more.';
  }
  let drift: DriftRate | null = null;
  if (draft.drifts) {
    const rate = { seconds: WHOLE.test(draft.seconds) ? Number(draft.seconds) : NaN, per: draft.per };
    const problem = rateError(rate);
    if (problem) errors.seconds = problem;
    else drift = rate;
  }
  return { facts: { when, showed: optional('showed'), setTo: optional('setTo'), within }, drift, errors };
}

const momentOf = (time: number): Moment => {
  const [, day, clock] = /^Day (-?\d+) (\d\d:\d\d)$/.exec(formatTime(time))!;
  return { day: day!, time: clock! };
};

/** The facts the form can change: those one statement says, or none yet. */
export function editable(network: Network, clockId: ClockId, resetId: ResetId): Record<FactName, boolean> {
  const one = (fact: FactName) => {
    const [first, second] = factStatements(network, clockId, resetId, fact);
    if (second) return false;
    // An error that is not the same either way cannot be shown in one box.
    const r = first?.relation;
    return !(fact === 'within' && r?.kind === 'offset' && !(r.min !== null && r.max !== null && r.min === 0 - r.max));
  };
  return { when: one('when'), showed: one('showed'), setTo: one('setTo'), within: one('within') };
}

export function draftOfReset(network: Network, clockId: ClockId, resetId: ResetId): ResetDraft {
  const can = editable(network, clockId, resetId);
  const said = (fact: FactName) => (can[fact] ? factStatements(network, clockId, resetId, fact)[0]?.relation : undefined);
  const reset = network.clocks.find((c) => c.id === clockId)!.resets!.find((r) => r.id === resetId)!;
  const draft: ResetDraft = { ...emptyResetDraft, reason: reset.reason ?? '' };
  const when = said('when');
  if (when?.kind === 'at') Object.assign(draft, { whenKind: 'exactly', from: momentOf(when.time), to: momentOf(when.time) });
  if (when?.kind === 'within' && when.min !== null && when.max !== null) {
    Object.assign(draft, { whenKind: 'between', from: momentOf(when.min), to: momentOf(when.max) });
  }
  const showed = said('showed');
  if (showed?.kind === 'reading') draft.showed = momentOf(showed.shown);
  const setTo = said('setTo');
  if (setTo?.kind === 'reading') draft.setTo = momentOf(setTo.shown);
  const within = said('within');
  if (within?.kind === 'offset') Object.assign(draft, { what: 'trusted', within: String(within.max) });
  return draft;
}

/**
 * An interval open at one end cannot be shown in the form, so is left to the
 * list of statements.
 */
export function openTime(network: Network, clockId: ClockId, resetId: ResetId): boolean {
  const [first] = factStatements(network, clockId, resetId, 'when');
  return first?.relation.kind === 'within' && (first.relation.min === null || first.relation.max === null);
}

/** What the form is about to save, in plain words, including what it does not say. */
export function restate({ when, showed, setTo, within }: ResetFacts, clock: string): string[] {
  return [
    !when
      ? 'When it happened is not known.'
      : when.min === when.max
        ? `It happened at ${formatTime(when.min)}.`
        : `It happened some time from ${formatTime(when.min)} to ${formatTime(when.max)}.`,
    ...(showed === null ? [] : [`Just before, ${clock} showed ${formatTime(showed)}.`]),
    ...(setTo === null ? [] : [`${clock} was set to ${formatTime(setTo)}.`]),
    within === null
      ? `Nothing says how far out ${clock} was just afterwards.`
      : within === 0
        ? `Just afterwards, ${clock} was right.`
        : `Just afterwards, ${clock} was at most ${within} min out, either way.`,
    `It does not say how far out ${clock} was before.`,
  ];
}

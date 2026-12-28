// The words for an explanation, beside the ones the engine has for each step.
// No React. `name` gives the name of an event, or of a clock node.
import {
  clockNode,
  describeAhead,
  describeRate,
  driftAllowed,
  formatDuration,
  formatSeconds,
  formatTime,
  ORIGIN,
  type BoundStep,
  type ClockUse,
  type Network,
  type OpenSide,
  type ResetUse,
  type Side,
  type Unused,
  type WindowWhy,
} from '../engine';
import type { SideChange, Standing, TieUse } from './reasons';

type Name = (id: string) => string;

const listed = (items: readonly string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const resetAt = (network: Network, { clockId, resetId }: Pick<TieUse, 'clockId' | 'resetId'>) =>
  network.clocks.find((c) => c.id === clockId)!.resets!.find((r) => r.id === resetId)!.event;

/** What a step rests on beyond the statement shown with it. */
export function stepNotes(network: Network, step: BoundStep, name: Name): string[] {
  const notes: string[] = [];
  const { tie, drift, statementId } = step;
  if (tie) {
    const clock = network.clocks.find((c) => c.id === tie.clockId)!.name;
    notes.push(
      statementId
        ? `${statementId} is filed ${tie.side} the reset of ${clock} at ${name(resetAt(network, tie))}.`
        : `The resets of ${clock} happened in the order they are listed.`,
    );
  }
  if (!drift) return notes;

  const epoch = name(clockNode(drift.key));
  const rate = rateOf(network, drift.key);
  if (drift.shown !== undefined) {
    const { shown } = drift;
    const gap = drift.gap!;
    const moved = shown >= 0 ? `moved on by at most ${formatDuration(shown)}` : `went back by at least ${formatDuration(-shown)}`;
    const passed = gap >= 0 ? `at most ${formatDuration(gap)} can truly have passed` : `the second was at least ${formatDuration(-gap)} before the first`;
    notes.push(`Between the two readings ${epoch} ${moved}. Drifting ${describeRate(rate)}, ${passed}.`);
    notes.push(
      `Over that time its error can have changed by at most ${formatSeconds(driftAllowed(gap, rate))}. ` +
        'That is the most you allow, not a measured rate.',
    );
    return notes;
  }
  const errors = network.statements.filter((s) => [statementId, ...(step.also ?? [])].includes(s.id) && s.relation.kind === 'offset');
  for (const { id, relation } of errors) {
    if (relation.kind !== 'offset') continue;
    notes.push(
      relation.at === undefined
        ? `${id} limits how far out ${epoch} was at every moment, so drift needs no allowance.`
        : `${id} says how far out ${epoch} was at a reset. It is carried here allowing drift ${describeRate(rate)}, the most you allow.`,
    );
  }
  return notes;
}

function rateOf(network: Network, key: string) {
  const [clockId, resetId] = key.split('@');
  const clock = network.clocks.find((c) => c.id === clockId)!;
  return (resetId ? clock.resets!.find((r) => r.id === resetId)!.drift : clock.drift)!;
}

export function clockSentences({ key, rate, contradicted, ahead, narrowedBy }: ClockUse, name: Name): string[] {
  const clock = name(clockNode(key));
  if (contradicted) {
    const clash = `What is said of ${clock} cannot all be true, so it is set aside.`;
    const still = ahead && (ahead.min !== null || ahead.max !== null);
    return still ? [clash, `What it showed at a reset is still used, and by that it was ${describeAhead(ahead)}.`] : [clash];
  }
  if (rate) return [`${clock} can drift ${describeRate(rate)}. That is the most it is allowed to, not a measured rate.`];
  const steady = `${clock} keeps steady time, so it is wrong by the same amount throughout.`;
  if (!ahead) return [steady, 'Nothing in use says how far out it was.'];
  const ids = [...new Set(narrowedBy.flatMap((chain) => chain.steps.flatMap((s) => (s.statementId ? [s.statementId, ...(s.also ?? [])] : []))))];
  return [steady, `It was ${describeAhead(ahead)}.`, ...(ids.length > 0 ? [`Narrowed by ${listed(ids)}.`] : [])];
}

function when({ time }: ResetUse): string {
  if (time.status === 'conflicted') return 'When that was cannot be worked out, because what is said of it cannot all be true.';
  if (time.status !== 'absolute') return 'When that was is not known.';
  const { min, max } = time.bounds;
  if (min === null) return max === null ? 'When that was is not known.' : `That was no later than ${formatTime(max)}.`;
  if (max === null) return `That was no earlier than ${formatTime(min)}.`;
  return min === max ? `That was at ${formatTime(min)}.` : `That was between ${formatTime(min)} and ${formatTime(max)}.`;
}

export function resetSentences(network: Network, reset: ResetUse, name: Name): string[] {
  const clock = network.clocks.find((c) => c.id === reset.clockId)!.name;
  const { shownBefore, shownAfter, setAside } = reset;
  const shown =
    shownBefore.length > 0 && shownAfter.length > 0
      ? `What it showed just before (${listed(shownBefore)}) and just after (${listed(shownAfter)}) links its error on both sides.`
      : 'How far out it was before the reset is not carried over to after it.';
  return [
    `${clock} was reset at ${name(reset.event)}. ${when(reset)}`,
    'The reset itself gives no time. It only puts what the clock showed before it earlier than what it showed after.',
    shown,
    ...setAside.map((side) =>
      side === 'order'
        ? 'The order of this reset and the one before it is not relied on, because it does not fit.'
        : `The order ${side} this reset is not relied on, because it does not fit.`,
    ),
  ];
}

export function openSentences(side: Side, open: OpenSide, name: Name, reference: string): string[] {
  if (reference !== ORIGIN) {
    return [`Nothing in use limits how long ${side === 'earliest' ? 'before' : 'after'} ${name(reference)} it can be.`];
  }
  // What is so now. A statement not yet made could be set aside in its turn, so nothing is promised of one.
  const [end, direction] = side === 'earliest' ? ['earliest', 'fast'] : ['latest', 'slow'];
  const sentences = [
    ...open.events.map((id) => `It is tied to ${name(id)}, which has no ${end} time either.`),
    ...open.clocks.map((key) => {
      const clock = name(clockNode(key));
      return `It is tied to ${clock}, and nothing in use limits how ${direction} ${clock} can have been.`;
    }),
  ];
  return sentences.length > 0 ? sentences : [`Nothing in use limits how ${side === 'earliest' ? 'early' : 'late'} it can be.`];
}

/** Said where there is no window at all. */
export function missingSentences(why: WindowWhy, name: Name): string[] {
  const event = name(why.eventId);
  if (why.status === 'conflicted') {
    return ['What is said here cannot all be true, so no time is given. These are the statements that clash.'];
  }
  if (why.status === 'unlinked') return [`No statement in use connects ${event} with ${name(why.referenceId)}.`];
  if (why.status !== 'unanchored') return [];
  const others = why.group.filter((id) => id !== why.eventId).map(name);
  return [
    `Nothing in use ties ${event}, or anything linked with it, to a clock time.`,
    ...(others.length > 0 ? [`Linked with it: ${listed(others)}.`] : []),
    ...why.clocks.flatMap((c) => {
      const clock = name(clockNode(c.key));
      if (c.contradicted) return [`What is said of ${clock} cannot all be true, so none of that dates anything.`];
      if (c.rate) return [`Nothing in use ties ${clock} to true time.`];
      return c.ahead ? [] : [`Nothing in use says how far out ${clock} was.`];
    }),
  ];
}

const UNUSED: Record<Unused, string> = {
  off: 'switched off',
  unplaced: 'not known which side of a reset it is from',
  clash: 'its clock contradicts itself',
  reset: 'set aside at a reset',
  conflict: 'what is said of its events cannot all be true',
};

export const unusedText = (why: Unused, leftOut: boolean) => (leftOut ? 'left out in this what-if' : UNUSED[why]);

export type From = 'now' | 'then';

export function standingText(standing: Standing, from: From): string {
  if (standing === 'both') return 'Behind both answers';
  if (standing === 'excluded') return 'Left out in the what-if';
  if (standing === 'this') return from === 'now' ? 'Behind only your case’s answer' : 'Behind only the what-if’s answer';
  return from === 'now' ? 'Set aside in the what-if' : 'Set aside in your case now';
}

/** What differs about one limit, said of the what-if. */
export function changeSentences(network: Network, change: SideChange, name: Name): string[] {
  const { side, change: kind, restored, dropped, restoredTies, droppedTies, rerouted } = change;
  const limit = `${side} time`;
  const later = (side === 'earliest') === (kind === 'tighter');
  const first =
    kind === 'gained'
      ? `It now has ${side === 'earliest' ? 'an earliest' : 'a latest'} time.`
      : kind === 'lost'
        ? `It no longer has ${side === 'earliest' ? 'an earliest' : 'a latest'} time.`
        : kind === 'tighter' || kind === 'looser'
          ? `The ${limit} is ${later ? 'later' : 'earlier'} than in your case.`
          : rerouted
            ? `The ${limit} is the same, reached through other statements.`
            : kind === 'same'
              ? `The ${limit} is the same, for the same reasons.`
              : `There is no ${limit} either way.`;
  const order = (t: TieUse) =>
    t.side === 'order' ? 'the order of two resets' : `the order ${t.side} the reset at ${name(resetAt(network, t))}`;
  return [
    first,
    ...(restored.length > 0 ? [`It rests on ${listed(restored)}, not in use in your case now.`] : []),
    ...(restoredTies.length > 0 ? [`It rests on ${listed(restoredTies.map(order))}, not relied on in your case now.`] : []),
    ...(dropped.length > 0 ? [`Your case rests on ${listed(dropped)}, not in use in the what-if.`] : []),
    ...(droppedTies.length > 0 ? [`Your case rests on ${listed(droppedTies.map(order))}, not relied on in the what-if.`] : []),
  ];
}

// How the case with one statement left out differs from the case as it stands, with no React.
import {
  absoluteWindow,
  allEpochs,
  clockHistory,
  clockNode,
  describeAhead,
  flip,
  nodeNames,
  relativeWindow,
  scenario,
  shortfall,
  troubles,
  type AbsoluteWindow,
  type Bounds,
  type EventId,
  type Network,
  type RelativeWindow,
  type Scenario,
  type Solution,
  type StatementId,
} from '../engine';

/**
 * 'restored' and 'lost' are about having a time at all. 'moved' is a change that
 * is neither wholly narrower nor wholly wider. 'none' is no time either way.
 */
export type Change = 'restored' | 'lost' | 'narrowed' | 'widened' | 'moved' | 'same' | 'none';

export interface EventChange {
  eventId: EventId;
  now: AbsoluteWindow;
  then: AbsoluteWindow;
  change: Change;
}

export interface GapChange {
  from: EventId;
  to: EventId;
  now: RelativeWindow;
  then: RelativeWindow;
}

export interface ErrorChange {
  key: string;
  name: string;
  now: string;
  then: string;
}

export interface Comparison {
  scenario: Scenario;
  /** No contradiction of any sort is left. This does not show the statement was wrong. */
  resolves: boolean;
  events: EventChange[];
  /** Parts of clocks, with a steady error, whose error would be stated differently. */
  errors: ErrorChange[];
  /** Gaps that would be limited where they were not, or more narrowly, between events whose own times do not change. */
  gapsGained: GapChange[];
  /** Gaps that would lose a limit, widen or move, where neither event's own row already says so. */
  gapsLessPrecise: GapChange[];
  /** Set aside now, and in use in the scenario. */
  back: StatementId[];
  /** Set aside both now and in the scenario. */
  still: StatementId[];
  /** Set aside only in the scenario. */
  added: StatementId[];
  warnings: { now: string[]; then: string[] };
}

/** Whether every value `inner` allows, `outer` allows too. */
const inside = (inner: Bounds, outer: Bounds) =>
  (outer.min === null || (inner.min !== null && inner.min >= outer.min)) &&
  (outer.max === null || (inner.max !== null && inner.max <= outer.max));

export function compareBounds(now: Bounds, then: Bounds): 'same' | 'narrowed' | 'widened' | 'moved' {
  const narrower = inside(then, now);
  const wider = inside(now, then);
  return narrower && wider ? 'same' : narrower ? 'narrowed' : wider ? 'widened' : 'moved';
}

export function windowChange(now: AbsoluteWindow, then: AbsoluteWindow): Change {
  if (now.status === 'absolute') return then.status === 'absolute' ? compareBounds(now.bounds, then.bounds) : 'lost';
  return then.status === 'absolute' ? 'restored' : 'none';
}

/** A gap with at least one limit. */
const limited = (w: RelativeWindow): w is RelativeWindow & { status: 'related' } =>
  w.status === 'related' && (w.bounds.min !== null || w.bounds.max !== null);

const lessPrecise = (change: Change) => change === 'lost' || change === 'widened' || change === 'moved';

/** Statements left unused on suspicion, or because those about their part of a clock disagree. */
export const setAsideIn = ({ graph, clashes }: Solution): Set<StatementId> =>
  new Set([...graph.withheld, ...clashes.flatMap((c) => c.unused)]);

/** Every contradiction and clock warning, each in a line. */
export function warningsIn(network: Network, solution: Solution): string[] {
  const names = nodeNames(network);
  const name = (id: string) => names.get(id) ?? id;
  const inOrder = (ids: readonly StatementId[]) => network.statements.map((s) => s.id).filter((id) => ids.includes(id));
  const lines = troubles(solution).flatMap((trouble) => {
    if (trouble.kind === 'clock') return [`The statements about ${name(clockNode(trouble.clash.epoch))} disagree.`];
    if (trouble.kind === 'group') return [`${listed(inOrder(trouble.conflict.statementIds))} cannot all be true.`];
    return trouble.found.parts.map(({ clockId, resetId }) => {
      const clock = network.clocks.find((c) => c.id === clockId)!;
      const event = name(clock.resets!.find((r) => r.id === resetId)!.event);
      return `Something said about the reset of ${clock.name} at “${event}” does not fit.`;
    });
  });
  const { unassigned } = solution.graph;
  if (unassigned.length > 0) lines.push(`Not placed before or after a reset, so not in use: ${listed(inOrder(unassigned))}.`);
  for (const epoch of allEpochs(network.clocks)) {
    if (!epoch.drift) continue;
    const history = clockHistory(network, solution, epoch.key);
    if (history && shortfall(history) > 0) lines.push(`${name(clockNode(epoch.key))}’s readings do not quite fit its drift.`);
  }
  return [...new Set(lines)];
}

export function listed(ids: readonly string[]): string {
  if (ids.length === 0) return 'Nothing';
  return ids.length === 1 ? ids[0]! : `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}`;
}

function errorText(solution: Solution, key: string): string {
  if (solution.clashes.some((c) => c.epoch === key)) return 'its statements disagree';
  const window = absoluteWindow(solution, clockNode(key));
  if (window.status === 'conflicted') return 'no answer: a contradiction';
  return window.status === 'absolute' ? describeAhead(flip(window.bounds)) : 'not known';
}

export function compare(network: Network, solution: Solution, statementId: StatementId): Comparison {
  const what = scenario(network, statementId);
  const then = what.solution;
  const ids = network.events.map((e) => e.id);

  const events = ids.map((eventId): EventChange => {
    const [a, b] = [absoluteWindow(solution, eventId), absoluteWindow(then, eventId)];
    return { eventId, now: a, then: b, change: windowChange(a, b) };
  });

  const gapsGained: GapChange[] = [];
  const gapsLessPrecise: GapChange[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const [from, to] = [ids[i]!, ids[j]!];
      const [a, b] = [relativeWindow(solution, from, to), relativeWindow(then, from, to)];
      const change = limited(a) ? (limited(b) ? compareBounds(a.bounds, b.bounds) : 'lost') : limited(b) ? 'restored' : 'same';
      if (change === 'same') continue;
      const changes = [events[i]!.change, events[j]!.change];
      if (lessPrecise(change)) {
        if (!changes.some(lessPrecise)) gapsLessPrecise.push({ from, to, now: a, then: b });
      } else if (changes.every((c) => c === 'same' || c === 'none')) {
        gapsGained.push({ from, to, now: a, then: b });
      }
    }
  }

  const names = nodeNames(network);
  const errors = allEpochs(network.clocks).flatMap(({ key, drift }) => {
    if (drift) return [];
    const [a, b] = [errorText(solution, key), errorText(then, key)];
    return a === b ? [] : [{ key, name: names.get(clockNode(key)) ?? key, now: a, then: b }];
  });

  const before = setAsideIn(solution);
  const after = setAsideIn(then);
  const inOrder = network.statements.map((s) => s.id).filter((id) => id !== statementId);

  return {
    scenario: what,
    resolves: then.consistent,
    events,
    errors,
    gapsGained,
    gapsLessPrecise,
    back: inOrder.filter((id) => before.has(id) && !after.has(id)),
    still: inOrder.filter((id) => before.has(id) && after.has(id)),
    added: inOrder.filter((id) => !before.has(id) && after.has(id)),
    warnings: { now: warningsIn(network, solution), then: warningsIn(what.network, then) },
  };
}

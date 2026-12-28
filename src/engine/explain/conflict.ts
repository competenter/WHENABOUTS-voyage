import { statementsOf, type DriftSource, type Edge, type Tie } from '../compile/compile';
import { driftEdges, type DriftingClock } from '../compile/drift';
import { clockKeyOf, clockStepSentence, isClockNode, isMomentNode } from '../domain/clocks';
import { describeRate } from '../domain/drift';
import { allEpochs, nodeNames } from '../domain/epochs';
import { formatDuration, formatTime } from '../domain/time';
import { ORIGIN, type ClockId, type EventId, type Network, type StatementId } from '../domain/types';
import { bellmanFord } from '../graph/bellmanFord';
import { deletionMinimise } from './minimise';

export interface Conflict {
  /** Inclusion-minimal set of statements that cannot all be true. */
  statementIds: StatementId[];
  /** A negative cycle that uses only those statements. */
  cycle: Edge[];
  /** Sum of the cycle's weights; always negative. */
  total: number;
  eventIds: EventId[];
  clockIds: ClockId[];
}

/** `drifting` are the clocks whose limits are among the edges, to work those out again for fewer statements. */
export function findConflict(
  nodes: readonly string[],
  edges: readonly Edge[],
  drifting: readonly DriftingClock[] = [],
): Conflict | null {
  const first = bellmanFord(nodes.length, edges).cycle;
  if (!first) return null;

  const using = (ids: StatementId[]) => {
    const allowed = new Set(ids);
    const kept = edges.filter((e) => !e.drift && statementsOf(e).every((id) => allowed.has(id)));
    return bellmanFord(nodes.length, [...kept, ...driftEdges(drifting, allowed)]).cycle;
  };

  const candidates = [...new Set(first.flatMap(statementsOf))];
  const statementIds = deletionMinimise(candidates, (subset) => using(subset) !== null);
  const cycle = using(statementIds)!;

  const around = [...new Set(cycle.map((e) => nodes[e.from]!))].filter((id) => id !== ORIGIN);
  // An epoch's key is its clock's id, with the reset after an '@'.
  const clockOf = (key: string) => key.split('@')[0]!;
  const clockIds = around.filter(isClockNode).map((node) => clockOf(clockKeyOf(node)));
  return {
    statementIds,
    cycle,
    total: cycle.reduce((sum, e) => sum + e.weight, 0),
    eventIds: around.filter((id) => !isClockNode(id) && !isMomentNode(id)),
    clockIds: [...new Set([...clockIds, ...cycle.flatMap((e) => (e.drift ? clockOf(e.drift.key) : []))])],
  };
}

/**
 * Two checks of one drifting clock that cannot both be true: the clock moved on
 * by too much or too little for the time between them.
 */
function betweenChecks(clock: string, shown: number, gap: number, passed: number): string {
  if (shown >= 0) {
    return `${clock} moved on by no more than ${formatDuration(shown)} between the two, which takes no more than ${formatDuration(gap)}, but at least ${formatDuration(passed)} passed`;
  }
  if (passed > 0) return `${clock} went back by at least ${formatDuration(0 - shown)} between the two, while at least ${formatDuration(passed)} passed`;
  return `${clock} moved on by at least ${formatDuration(0 - shown)} between the two, which takes at least ${formatDuration(0 - gap)}, but no more than ${formatDuration(0 - passed)} passed`;
}

/** The order two moments are in, as a limit that comes from a reset. */
export const orderSentence = ({ side }: Tie, from: string, to: string) =>
  side === 'after' ? `${from} came no earlier than ${to}` : `${to} came no later than ${from}`;

export interface ExplanationStep {
  /** Empty for the order of two resets. */
  statementId: StatementId;
  also?: StatementId[];
  drift?: DriftSource;
  tie?: Tie;
  /** The statement in the user's own words. */
  description: string;
  /** The single bound this step of the loop takes from that statement. */
  bound: string;
  weight: number;
}

export interface Explanation {
  steps: ExplanationStep[];
  summary: string;
}

export function explainConflict(conflict: Conflict, nodes: readonly string[], network: Network): Explanation {
  const names = nodeNames(network);
  const epochs = allEpochs(network.clocks);
  const epochNamed = (key: string) => names.get(`@clock:${key}`) ?? key;
  const descriptions = new Map(network.statements.map((s) => [s.id, s.description]));
  const name = (node: number) => names.get(nodes[node]!) ?? nodes[node]!;

  const steps = conflict.cycle.map((edge): ExplanationStep => {
    const { from, to, weight, drift, tie, statementId, also } = edge;
    let bound: string;
    if (from === to && drift) {
      bound =
        drift.shown === undefined
          ? `what is said of ${epochNamed(drift.key)} at one moment cannot all be true`
          : betweenChecks(epochNamed(drift.key), drift.shown, drift.gap!, drift.gap! - weight);
    } else if (tie && from !== 0 && to !== 0) {
      bound = orderSentence(tie, name(from), name(to));
    } else if (isClockNode(nodes[from]!) || isClockNode(nodes[to]!)) {
      bound = clockStepSentence(nodes[from]!, nodes[to]!, weight, (node) => names.get(node) ?? node);
    } else if (nodes[from] === ORIGIN) {
      bound = `${name(to)} is no later than ${formatTime(weight)}`;
    } else if (nodes[to] === ORIGIN) {
      bound = `${name(from)} is no earlier than ${formatTime(0 - weight)}`;
    } else if (weight >= 0) {
      bound = `${name(to)} is at most ${formatDuration(weight)} after ${name(from)}`;
    } else {
      bound = `${name(from)} is at least ${formatDuration(-weight)} after ${name(to)}`;
    }
    const description = descriptions.get(statementId) ?? '';
    return { statementId, ...(also && { also }), ...(drift && { drift }), ...(tie && { tie }), description, bound, weight };
  });

  const [only] = conflict.cycle;
  if (only!.from === only!.to && only!.drift) {
    const { key } = only!.drift!;
    const rate = epochs.find((e) => e.key === key)!.drift!;
    const summary =
      `These 2 statements cannot both be true if ${epochNamed(key)} gains or loses ${describeRate(rate)}; ` +
      'removing either one makes this set consistent.';
    return { steps, summary };
  }

  const count = conflict.statementIds.length;
  const cancels = conflict.clockIds.length > 0 ? 'every event and clock' : 'every event';
  if (count === 0) return { steps, summary: 'The resets cannot have happened in this order.' };
  const lead =
    `Following these bounds around the loop, ${cancels} cancels out and leaves ` +
    `0 ≤ −${formatDuration(-conflict.total)}, which is impossible. `;

  // A clash at a reset is reduced only against the sides it was found on.
  if (conflict.cycle.some((e) => e.tie)) {
    const said = count === 1 ? 'This statement does not fit' : `These ${count} statements do not all fit`;
    const each = count === 1 ? '' : ' Leave any one of them out and this loop is broken.';
    const summary = `${lead}${said} with the order a reset puts things in.${each} It is not claimed to be the smallest set that clashes.`;
    return { steps, summary };
  }

  const summary =
    lead +
    (count === 1
      ? 'This statement cannot be true by itself.'
      : `These ${count} statements cannot all be true; removing any one of them makes this set consistent.`);

  return { steps, summary };
}

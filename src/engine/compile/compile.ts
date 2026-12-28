import { clockNode, momentNode } from '../domain/clocks';
import { allEpochs, epochOf, isUnassigned, type Epoch } from '../domain/epochs';
import { normalForm, relationError } from '../domain/relations';
import { ORIGIN, type ClockId, type Network, type ResetId, type Statement, type StatementId } from '../domain/types';
import { clockClashes, type ClockClash } from './clockClashes';
import { driftEdges, driftingClocks, driftLinks, type DriftingClock } from './drift';
import { isolate, type Misdated, type ResetBreak } from './isolate';

/** What a limit from a drifting clock is worked out from, besides its statements. */
export interface DriftSource {
  clockId: ClockId;
  /** The epoch that drifts, which for a clock never reset is the clock's id. */
  key: string;
  /** The second statement it needs, if it needs one. */
  withId?: StatementId;
  /** The most the clock moved on between two moments, and the longest that can have taken. */
  shown?: number;
  gap?: number;
}

export type ResetSide = 'before' | 'after' | 'order';

/** A limit that exists only because of a reset: which side of it, or the order of two. */
export interface Tie {
  clockId: ClockId;
  resetId: ResetId;
  side: ResetSide;
}

/** The difference constraint t[to] - t[from] <= weight. */
export interface Edge {
  from: number;
  to: number;
  weight: number;
  /** The statement it rests on, empty for the order of two resets. */
  statementId: StatementId;
  /** Any others it needs as well, as limits from a drifting clock do. */
  also?: StatementId[];
  drift?: DriftSource;
  tie?: Tie;
}

export const statementsOf = ({ statementId, also = [] }: Pick<Edge, 'statementId' | 'also'>): StatementId[] =>
  statementId ? [statementId, ...also] : [];

export interface CompiledGraph {
  /** nodes[0] is always the origin; then the event ids, the clock nodes and the moments of checks. */
  nodes: string[];
  index: Map<string, number>;
  edges: Edge[];
  epochs: Epoch[];
  /** Epochs that contradict themselves; none of their statements is among the edges. */
  clashes: ClockClash[];
  /** Epochs in use that can drift. Their nodes have no edges, only links. */
  drifting: DriftingClock[];
  links: Edge[];
  /** Places where what surrounds a reset could not all be true, and what was therefore not used. */
  breaks: ResetBreak[];
  /** Statements not used on account of those. */
  withheld: StatementId[];
  /** Stated times of resets among them that a part of a clock cannot be true with. */
  misdated: Misdated[];
  /** Statements about an unknown part of a clock's history, which are never used. */
  unassigned: StatementId[];
}

export function compileStatement(statement: Statement, index: Map<string, number>): Edge[] {
  if (!statement.enabled || isUnassigned(statement.relation)) return [];
  const problem = relationError(statement.relation);
  if (problem) throw new Error(`Statement ${statement.id}: ${problem}`);

  const { relation, id } = statement;
  const { reference, target, min, max } = normalForm(relation);
  const from = index.get(reference);
  const to = index.get(target);
  if (from === undefined || to === undefined) {
    throw new Error(`Statement ${id} refers to an unknown event or clock.`);
  }

  const edges: Edge[] = [];
  const limit = (from: number, to: number, min: number | null, max: number | null) => {
    if (max !== null) edges.push({ from, to, weight: max, statementId: id });
    // `0 - min` rather than `-min`: negating 0 would give -0.
    if (min !== null) edges.push({ from: to, to: from, weight: 0 - min, statementId: id });
  };
  const moment = index.get(momentNode(id));
  if (relation.kind === 'calibration' && moment !== undefined) {
    // Kept as two limits, so that the moment of the check can be ordered against the resets.
    limit(0, moment, relation.min, relation.max);
    limit(to, moment, relation.shown - relation.early, relation.shown + relation.late);
  } else {
    limit(from, to, min, max);
  }
  return edges;
}

export function compile(network: Network): CompiledGraph {
  const epochs = allEpochs(network.clocks);
  const reset = new Set(network.clocks.filter((c) => c.resets?.length).map((c) => c.id));
  const moments = network.statements.flatMap(({ id, enabled, relation: r }) =>
    enabled && r.kind === 'calibration' && reset.has(r.clock) && r.epoch !== null ? [momentNode(id)] : [],
  );
  const nodes = [ORIGIN, ...network.events.map((e) => e.id), ...epochs.map((e) => clockNode(e.key)), ...moments];
  const index = new Map(nodes.map((id, i) => [id, i]));
  if (index.size !== nodes.length) throw new Error('Event ids and clock ids must be unique.');
  const compiled = network.statements.map((statement) => ({ statement, edges: compileStatement(statement, index) }));
  const driftable = driftingClocks(network, index);
  const clashes = clockClashes(network, nodes, compiled, driftable);
  const unassigned = network.statements.filter((s) => s.enabled && isUnassigned(s.relation)).map((s) => s.id);
  const shared = { nodes, index, epochs, clashes, unassigned };

  if (reset.size > 0) return { ...shared, ...isolate({ network, nodes, index, compiled, drifting: driftable, clashes }) };

  const apart = new Set([...clashes.map((c) => c.epoch), ...driftable.map((c) => c.key)]);
  const edges = compiled.flatMap((c) => (apart.has(epochOf(c.statement.relation) ?? '') ? [] : c.edges));
  const drifting = driftable.filter((d) => !clashes.some((c) => c.epoch === d.key));
  return { ...shared, edges: [...edges, ...driftEdges(drifting)], drifting, links: driftLinks(drifting), breaks: [], misdated: [], withheld: [] };
}

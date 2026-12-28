// Which statements the solve itself holds under suspicion, and why. Nothing is
// worked out again here: this gathers what the contradictions and the isolation
// of resets already name. See docs/design/what-if.md.
import type { ClockClash } from '../compile/clockClashes';
import type { Ground, ResetBreak } from '../compile/isolate';
import type { Network, StatementId } from '../domain/types';
import type { Solution } from '../solve/solve';
import type { Conflict } from './conflict';

/** One contradiction, of whichever sort. */
export type Trouble =
  | { kind: 'clock'; clash: ClockClash }
  | { kind: 'reset'; found: ResetBreak }
  | { kind: 'group'; conflict: Conflict };

/** Every contradiction in a solution, in the order they are reported. */
export function troubles({ components, clashes, graph }: Solution): Trouble[] {
  return [
    ...clashes.map((clash): Trouble => ({ kind: 'clock', clash })),
    ...graph.breaks.map((found): Trouble => ({ kind: 'reset', found })),
    ...components.flatMap((c): Trouble[] => (c.conflict ? [{ kind: 'group', conflict: c.conflict }] : [])),
  ];
}

export type SuspectGround =
  | Ground
  /** One of a minimal set that cannot all be true. */
  | 'loop'
  /** Disagrees with another statement of the same clock. */
  | 'contested'
  /** A stated time of a reset that a part of a clock cannot be true with. */
  | 'misdated';

export interface Implication {
  /** Which of `troubles` it is part of. */
  trouble: number;
  grounds: SuspectGround[];
}

export interface Suspect {
  statementId: StatementId;
  /** Empty where it was set aside and no one contradiction names it. */
  implications: Implication[];
}

/**
 * The statements named by a contradiction or set aside on account of one, in the
 * order of the case. The order says nothing of which is more likely to be wrong.
 */
export function suspects(network: Network, solution: Solution): Suspect[] {
  const found = new Map<StatementId, Map<number, Set<SuspectGround>>>();
  const mark = (id: StatementId, trouble: number, ground: SuspectGround) => {
    let at = found.get(id);
    if (!at) found.set(id, (at = new Map()));
    let grounds = at.get(trouble);
    if (!grounds) at.set(trouble, (grounds = new Set()));
    grounds.add(ground);
  };

  troubles(solution).forEach((trouble, i) => {
    if (trouble.kind === 'group') {
      for (const id of trouble.conflict.statementIds) mark(id, i, 'loop');
    } else if (trouble.kind === 'clock') {
      const { contested, joint, conflicts, epoch } = trouble.clash;
      for (const id of contested) mark(id, i, joint.includes(id) ? 'loop' : 'contested');
      for (const id of conflicts.flatMap((c) => c.statementIds)) if (!contested.includes(id)) mark(id, i, 'loop');
      for (const m of solution.graph.misdated) if (m.epoch === epoch) mark(m.statementId, i, 'misdated');
    } else {
      const { conflict, grounds } = trouble.found;
      for (const id of conflict.statementIds) mark(id, i, 'loop');
      for (const [ground, ids] of grounds) for (const id of ids) mark(id, i, ground);
    }
  });

  const withheld = new Set(solution.graph.withheld);
  return network.statements.flatMap(({ id }) => {
    const at = found.get(id);
    if (!at && !withheld.has(id)) return [];
    const implications = [...(at ?? [])].map(([trouble, grounds]) => ({ trouble, grounds: [...grounds] }));
    return [{ statementId: id, implications }];
  });
}

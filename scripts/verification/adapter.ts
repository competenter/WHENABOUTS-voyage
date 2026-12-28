// Hands the application's answers to the checker in the checker's own terms.
// ENGINE points it at a copy of the engine, which is how faults are planted.
import type { Network, Solution, Statement as AppStatement } from '../../src/engine';
import type { Case, Claim, Statement, Subject } from './checker';

const E: typeof import('../../src/engine') = await import(
  process.env.ENGINE ?? new URL('../../src/engine/index.ts', import.meta.url).href
);

const statement = (s: Statement): AppStatement => ({ ...s, description: '', origin: 'user' });

const network = (c: Case): Network => ({
  events: c.events.map((id) => ({ id, name: id })),
  clocks: (c.clocks ?? []).map((id) => ({ id, name: id, ...(c.rates?.[id] && { drift: c.rates[id] }) })),
  statements: c.statements.map(statement),
});

const solved = new WeakMap<Case, { network: Network; solution: Solution }>();

function solveOnce(c: Case) {
  let entry = solved.get(c);
  if (!entry) {
    const built = network(c);
    solved.set(c, (entry = { network: built, solution: E.solve(built) }));
  }
  return entry;
}

const shown = (w: { status: string; bounds?: { min: number | null; max: number | null } }) => ({
  status: w.status,
  min: w.bounds?.min ?? null,
  max: w.bounds?.max ?? null,
});

function claim(n: Network, solution: Solution): Claim {
  const { nodes } = solution.graph;
  const contradiction = (conflict: NonNullable<Solution['components'][number]['conflict']>) => ({
    statementIds: conflict.statementIds,
    total: conflict.total,
    cycle: conflict.cycle.map((e) => ({ from: nodes[e.from]!, to: nodes[e.to]!, weight: e.weight, statementId: e.statementId, withId: e.also?.[0] })),
    sentences: E.explainConflict(conflict, nodes, n).steps.map((s) => s.bound),
  });
  return {
    nodes,
    clashes: solution.clashes.map((clash) => ({ ...clash, conflicts: clash.conflicts.map(contradiction) })),
    window: (event) => shown(E.absoluteWindow(solution, event)),
    relative: (reference, event) => shown(E.relativeWindow(solution, reference, event)),
    componentOf: solution.componentOf,
    consistent: solution.consistent,
    distance: (a, b) => solution.distances[a * nodes.length + b]!,
    components: solution.components.map(({ eventIds, clockIds, anchored, consistent, conflict }) => ({
      eventIds,
      clockIds,
      anchored,
      consistent,
      conflict: conflict && contradiction(conflict),
    })),
  };
}

/** Events and clocks are named by their ids in these cases. */
const name = (node: string) => node.replace('@clock:', '');

export const application: Subject = {
  solve(c) {
    const { network: n, solution } = solveOnce(c);
    return claim(n, solution);
  },
  history(c, clock) {
    const { network: n, solution } = solveOnce(c);
    const history = E.clockHistory(n, solution, clock);
    return history && { moments: history.moments, steps: history.steps, errorAt: (time) => E.errorBetween(history, time) };
  },
  readings(c, reference) {
    const { network: n, solution } = solveOnce(c);
    return E.readingRanges(n, solution, reference).map(({ statementId, setAside, basis, bounds }) => ({
      statementId,
      setAside,
      basis,
      min: bounds?.min ?? null,
      max: bounds?.max ?? null,
    }));
  },
  chain(c, reference, event, side) {
    const chain = E.boundChain(solveOnce(c).solution, reference, event, side);
    return (
      chain && {
        value: chain.value,
        steps: chain.steps.map((step) => ({
          ...step,
          withId: step.also?.[0],
          sentence: E.stepSentence(step, side, name),
          limitSentence: E.limitSentence(step, side, reference, name),
        })),
      }
    );
  },
  without(c, reference, event, statementId) {
    const rest = E.boundsWithout(solveOnce(c).network, reference, event, statementId);
    return rest.status === 'bounded' ? { status: 'bounded', ...rest.bounds } : rest;
  },
  tighten(c, extra) {
    const { network: n, solution } = solveOnce(c);
    const quick = E.tighten(solution, statement(extra));
    return quick && claim({ ...n, statements: [...n.statements, statement(extra)] }, quick);
  },
};

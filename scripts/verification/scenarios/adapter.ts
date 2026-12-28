// Asks the application which statements it offers to leave out, and what it says
// without each. ENGINE points it at a copy of the engine, as for planted faults.
import { answerOf, network } from '../resets/adapter';
import type { ResetCase } from '../resets/model';
import type { Scenarios } from './check';

const E: typeof import('../../../src/engine') = await import(
  process.env.ENGINE ?? new URL('../../../src/engine/index.ts', import.meta.url).href
);

/** Anything that writes to the case given to it throws. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

export const application: Scenarios = {
  candidates(c: ResetCase) {
    const net = frozen(network(c));
    return E.suspects(net, E.solve(net)).map((s) => s.statementId);
  },
  loops(c: ResetCase) {
    return E.troubles(E.solve(frozen(network(c)))).flatMap((trouble): { kind: string; ids: string[] }[] =>
      trouble.kind === 'group'
        ? [{ kind: trouble.kind, ids: [...trouble.conflict.statementIds] }]
        : trouble.kind === 'reset'
          ? [{ kind: trouble.kind, ids: [...trouble.found.conflict.statementIds] }]
          : trouble.clash.conflicts.map((conflict) => ({ kind: trouble.kind, ids: [...conflict.statementIds] })),
    );
  },
  contradictions(c: ResetCase) {
    const found = E.troubles(E.solve(frozen(network(c))));
    return {
      clocks: found.flatMap((t) => (t.kind === 'clock' ? [t.clash.epoch] : [])),
      ties: [...new Set(found.flatMap((t) => (t.kind === 'reset' ? t.found.parts.map((p) => `${p.resetId} ${p.side}`) : [])))],
      groups: found.filter((t) => t.kind === 'group').length,
    };
  },
  scenario(c: ResetCase, statementId: string) {
    const { solution } = E.scenario(frozen(network(c)), statementId);
    return { answer: answerOf(c, solution), consistent: solution.consistent };
  },
};

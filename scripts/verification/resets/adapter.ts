// Hands the application's answer to a case with resets back in the checker's terms.
// ENGINE points it at a copy of the engine, which is how faults are planted.
import type { Network, Solution } from '../../../src/engine';
import { allEpochs, type Answer, type ResetCase, type Subject, type Window } from './model';

const E: typeof import('../../../src/engine') = await import(
  process.env.ENGINE ?? new URL('../../../src/engine/index.ts', import.meta.url).href
);

export const network = (c: ResetCase): Network => ({
  events: c.events.map((id) => ({ id, name: id })),
  clocks: c.clocks.map((id) => ({
    id,
    name: id,
    ...(c.rates?.[id] && { drift: c.rates[id] }),
    ...(c.resets?.[id] && { resets: c.resets[id].map(({ id, event, rate }) => ({ id, event, ...(rate && { drift: rate }) })) }),
  })),
  statements: c.statements.map((s) => ({ ...s, description: '', origin: 'user' })),
});

const shown = (w: { status: string; bounds?: { min: number | null; max: number | null } }): Window => ({
  status: w.status,
  min: w.bounds?.min ?? null,
  max: w.bounds?.max ?? null,
});

export function answerOf(c: ResetCase, solution: Solution): Answer {
  const { graph } = solution;
  const pairs = c.events.flatMap((a) => c.events.filter((b) => b !== a).map((b) => [a, b] as const));
  return {
    windows: Object.fromEntries(c.events.map((id) => [id, shown(E.absoluteWindow(solution, id))])),
    gaps: Object.fromEntries(pairs.map(([a, b]) => [`${a}>${b}`, shown(E.relativeWindow(solution, a, b))])),
    corrections: Object.fromEntries(
      allEpochs(c)
        .filter((e) => !e.rate)
        .map((e) => [e.key, shown(E.absoluteWindow(solution, E.clockNode(e.key)))]),
    ),
    clashing: solution.clashes.map((clash) => clash.epoch),
    withheld: [...graph.withheld],
    setAside: [...new Set(graph.breaks.flatMap((b) => b.parts.map((p) => `${p.resetId} ${p.side}`)))],
    conflicted: c.events.filter((id) => !solution.components[solution.componentOf[graph.index.get(id)!]!]!.consistent),
    unassigned: [...graph.unassigned],
  };
}

export const application: Subject = (c) => answerOf(c, E.solve(network(c)));

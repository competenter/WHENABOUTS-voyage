import { describe, expect, it } from 'vitest';
import { network } from '../scripts/verification/resets/adapter';
import { historyCase, MISTAKES, random, tinyResetCase } from '../scripts/verification/resets/generate';
import { clockHistory, epochsOf, explainConflict, readingRanges, solve, suspects, troubles, type Network } from '../src/engine';
import { dependsOn } from '../src/interaction/clockView';
import { compare } from '../src/interaction/comparison';
import { chartOf, partView } from '../src/interaction/resetView';
import { disputes, timelineGroups } from '../src/interaction/timelineModel';

function drawAll(n: Network) {
  const solution = solve(n);
  timelineGroups(n, solution, {});
  disputes(n, solution);
  for (const event of n.events) readingRanges(n, solution, event.id);
  for (const trouble of troubles(solution)) {
    const conflicts = trouble.kind === 'clock' ? trouble.clash.conflicts : [trouble.kind === 'reset' ? trouble.found.conflict : trouble.conflict];
    for (const conflict of conflicts) explainConflict(conflict, solution.graph.nodes, n);
  }
  for (const clock of n.clocks) {
    dependsOn(n, solution, clock.id);
    if (clock.resets) chartOf(solution, clock, epochsOf(clock).map((epoch) => partView(n, solution, epoch)));
    for (const epoch of epochsOf(clock)) clockHistory(n, solution, epoch.key);
  }
  for (const { statementId } of suspects(n, solution)) {
    const { scenario } = compare(n, solution, statementId);
    readingRanges(scenario.network, scenario.solution);
  }
}

const broken = (cases: Network[]) =>
  cases.flatMap((n) => {
    try {
      drawAll(n);
      return [];
    } catch (error) {
      return [`${(error as Error).message}\n${JSON.stringify(n)}`];
    }
  });

describe('every view of a case', () => {
  it('draws small cases, contradictory or not', () => {
    const r = random(5);
    expect(broken(Array.from({ length: 600 }, (_, i) => network(tinyResetCase(r, i % 2 === 0)))).slice(0, 1)).toEqual([]);
  });

  it('draws histories with a mistake in them', () => {
    const r = random(11);
    const cases = MISTAKES.flatMap((mistake) => Array.from({ length: 8 }, (_, i) => network(historyCase(r, mistake, i % 2 === 0, i % 4 < 2).case)));
    expect(broken(cases).slice(0, 1)).toEqual([]);
  });
});

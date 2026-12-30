import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clocklessCase, random } from '../scripts/verification/generate';
import { boundChain, explainConflict, ORIGIN, solve, stepSentence, type Network } from '../src/engine';
import { parseJson, serialise } from '../src/persistence/schema';
import { SCENARIOS } from '../src/samples/scenarios';

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

function digest(network: Network): string {
  const solution = solve(network);
  const { nodes } = solution.graph;
  const chains = network.events.flatMap((e) =>
    (['earliest', 'latest'] as const).map((side) =>
      boundChain(solution, ORIGIN, e.id, side)?.steps.map((s) => [s.statementId, stepSentence(s, side, (id) => id)]),
    ),
  );
  const seen = {
    consistent: solution.consistent,
    componentOf: solution.componentOf,
    components: solution.components
      .filter((c) => c.eventIds.length > 0)
      .map(({ eventIds, anchored, consistent, conflict }) => ({
        eventIds,
        anchored,
        consistent,
        conflict: conflict && [conflict.statementIds, conflict.cycle, explainConflict(conflict, nodes, network)],
      })),
    distances: [...solution.distances].map(String),
    chains,
    file: serialise(network),
  };
  return createHash('sha256').update(JSON.stringify(seen)).digest('hex').slice(0, 16);
}

function generated(): Network[] {
  const rng = random(7);
  return Array.from({ length: 400 }, () => {
    const { case: c } = clocklessCase(rng);
    return {
      events: c.events.map((id) => ({ id, name: id })),
      clocks: [],
      statements: c.statements.map((s) => ({ ...s, description: s.id, origin: 'user' as const })),
    };
  });
}

describe('cases without clocks', () => {
  const samples = SCENARIOS.filter((s) => s.network.clocks.length === 0);
  const now = () => ({ samples: samples.map((s) => digest(s.network)), generated: generated().map(digest) });

  it('solve, explain and save as before', () => {
    const path = fixture('clockless-solutions.json');
    if (process.env.WRITE_REFERENCE && !existsSync(path)) writeFileSync(path, `${JSON.stringify(now(), null, 1)}\n`);
    expect(now()).toEqual(JSON.parse(readFileSync(path, 'utf8')));
  });

  it('loads a saved version 1 file and writes the same bytes back', () => {
    const file = readFileSync(fixture('v1-case.json'), 'utf8');
    const result = parseJson(file);
    if (!result.ok) throw new Error(result.error);
    expect(serialise(result.network)).toBe(file);
  });
});

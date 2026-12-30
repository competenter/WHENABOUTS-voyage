import { describe, expect, it } from 'vitest';
import { absoluteWindow, solve, troubles, type Network } from '../src/engine';
import { practice } from '../src/samples/practice';

const minutes = (clock: string) => {
  const [h, m] = clock.split(':').map(Number);
  return h! * 60 + m!;
};
const range = (from: string, to: string) => ({ status: 'absolute', bounds: { min: minutes(from), max: minutes(to) } });
const times = (network: Network) => {
  const solution = solve(network);
  return Object.fromEntries(network.events.map((e) => [e.name, absoluteWindow(solution, e.id)]));
};
const without = (network: Network, id: string): Network => ({ ...network, statements: network.statements.filter((s) => s.id !== id) });

describe('the numbers the tutorial states', () => {
  it('starts with the drums at 18:10 to 18:20 and no time for the fireworks', () => {
    const at = times(practice(2));
    expect(at['Drums start']).toMatchObject(range('18:10', '18:20'));
    expect(at['Fireworks']!.status).not.toBe('absolute');
  });

  it('puts the fireworks at 18:40 to 19:05 once the user has added a statement', () => {
    expect(times(practice(3))['Fireworks']).toMatchObject(range('18:40', '19:05'));
  });

  it('narrows both by way of the camera', () => {
    const at = times(practice(5));
    expect(at['Fireworks']).toMatchObject(range('18:46', '18:49'));
    expect(at['Drums start']).toMatchObject(range('18:10', '18:19'));
  });

  it('has the camera and the neighbour miss each other by 16 minutes', () => {
    const [trouble, ...rest] = troubles(solve(practice(6)));
    expect(rest).toEqual([]);
    const conflict = solve(practice(6)).components.find((c) => c.conflict)!.conflict!;
    expect(trouble).toBeDefined();
    expect([...conflict.statementIds].sort()).toEqual(['s4', 's5', 's6']);
    expect(conflict.total).toBe(-16);
  });

  it('is settled by leaving out the neighbour, but not the camera reading', () => {
    expect(solve(without(practice(6), 's5')).consistent).toBe(false);
    expect(solve(without(practice(6), 's6')).consistent).toBe(true);
    expect(times(without(practice(6), 's6'))).toEqual(times(practice(5)));
  });
});

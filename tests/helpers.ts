import * as fc from 'fast-check';
import type { Network, Relation, Statement } from '../src/engine';

export function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => void (data[key] = value),
  };
}

export const events = (...names: string[]) => names.map((name) => ({ id: name, name }));

export const statement = (id: string, relation: Relation, enabled = true): Statement => ({
  id,
  description: id,
  relation,
  enabled,
  origin: 'user',
});

export function network(names: string[], relations: Relation[]): Network {
  return { events: events(...names), clocks: [], statements: relations.map((r, i) => statement(`s${i + 1}`, r)) };
}

export const between = (reference: string, target: string, min: number, max: number): Relation => ({
  kind: 'between',
  reference,
  target,
  min,
  max,
});

export const difference = (reference: string, target: string, min: number | null, max: number | null): Relation => ({
  kind: 'difference',
  reference,
  target,
  min,
  max,
});

export const at = (event: string, time: number): Relation => ({ kind: 'at', event, time });

/** Arbitrary networks, consistent or not, over a few events with small offsets. */
export function arbitraryNetwork(maxEvents = 4, maxStatements = 6, range = 6): fc.Arbitrary<Network> {
  return fc.integer({ min: 2, max: maxEvents }).chain((size) => {
    const names = Array.from({ length: size }, (_, i) => `e${i}`);
    const pair = fc.uniqueArray(fc.constantFrom(...names), { minLength: 2, maxLength: 2 });
    const bounds = fc
      .tuple(fc.option(fc.integer({ min: -range, max: range })), fc.option(fc.integer({ min: -range, max: range })))
      .filter(([a, b]) => a !== null || b !== null)
      .map(([a, b]) => (a !== null && b !== null && a > b ? ([b, a] as const) : ([a, b] as const)));
    const relative = fc.tuple(pair, bounds).map(([[r, t], [min, max]]) => difference(r!, t!, min, max));
    const absolute = fc
      .tuple(fc.constantFrom(...names), fc.integer({ min: -range, max: range }))
      .map(([e, time]) => at(e, time));
    const relation = fc.oneof({ arbitrary: relative, weight: 5 }, { arbitrary: absolute, weight: 1 });
    return fc.array(relation, { maxLength: maxStatements }).map((relations) => network(names, relations));
  });
}

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LIMITS, parseJson, parseNetwork, serialise } from '../src/persistence/schema';
import { KEY, load, REJECTED_KEY, save, type KeyValue } from '../src/persistence/storage';
import { SCENARIOS } from '../src/samples/scenarios';
import { arbitraryNetwork } from './helpers';

function memory(initial: Record<string, string> = {}): KeyValue & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}

const file = (patch: object) => ({ format: 'whenabouts', version: 1, events: [], statements: [], ...patch });

describe('import validation', () => {
  it('round-trips every sample and any generated network', async () => {
    for (const { network } of SCENARIOS) expect(parseJson(serialise(network))).toEqual({ ok: true, network });
    await fc.assert(
      fc.property(arbitraryNetwork(), (n) => {
        expect(parseJson(serialise(n))).toEqual({ ok: true, network: n });
      }),
    );
  });

  it('never throws on arbitrary input', async () => {
    await fc.assert(
      fc.property(fc.anything(), fc.anything(), fc.anything(), (a, b, c) => {
        parseNetwork(a);
        parseNetwork(file({ events: [b], statements: [c] }));
      }),
      { numRuns: 500 },
    );
    await fc.assert(fc.property(fc.string(), (s) => void parseJson(s)));
  });

  it('rejects bad references, duplicate ids, bad bounds and oversize data', () => {
    const events = [{ id: 'e1', name: 'A' }, { id: 'e2', name: 'B' }];
    const good = {
      id: 's1',
      description: '',
      enabled: true,
      origin: 'user',
      relation: { kind: 'before', first: 'e1', second: 'e2' },
    };
    const ok = (patch: object) => parseNetwork(file(patch)).ok;
    expect(ok({ events, statements: [good] })).toBe(true);
    expect(ok({ events, statements: [{ ...good, relation: { kind: 'before', first: 'e1', second: 'e9' } }] })).toBe(false);
    expect(ok({ events, statements: [good, good] })).toBe(false);
    expect(ok({ events: [events[0], events[0]] })).toBe(false);
    expect(ok({ events: [{ id: '@origin', name: 'A' }] })).toBe(false);
    expect(ok({ events: [{ id: 'e1', name: 'x'.repeat(LIMITS.name + 1) }] })).toBe(false);
    expect(ok({ events, statements: [{ ...good, relation: { kind: 'at', event: 'e1', time: 1e12 } }] })).toBe(false);
    expect(parseJson(' '.repeat(LIMITS.bytes + 1)).ok).toBe(false);
  });

  it('keeps markup as plain text and drops unknown fields', () => {
    const result = parseNetwork(file({ events: [{ id: 'e1', name: '<img src=x onerror=alert(1)>', extra: 1 }] }));
    const events = [{ id: 'e1', name: '<img src=x onerror=alert(1)>' }];
    expect(result).toEqual({ ok: true, network: { events, clocks: [], statements: [] } });
  });
});

describe('local storage', () => {
  it('saves and loads', () => {
    const store = memory();
    expect(save(store, SCENARIOS[0]!.network)).toBeNull();
    expect(load(store)).toEqual({ network: SCENARIOS[0]!.network, warning: null });
  });

  it('keeps a backup of data it cannot read', () => {
    const store = memory({ [KEY]: '{broken' });
    const result = load(store);
    expect(result.network.events).toEqual([]);
    expect(result.warning).toMatch(/backup/);
    expect(store.data[REJECTED_KEY]).toBe('{broken');
  });

  it('warns instead of crashing when storage throws', () => {
    const broken: KeyValue = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(load(broken).warning).toMatch(/unavailable/);
    expect(save(broken, SCENARIOS[0]!.network)).toMatch(/could not be saved/);
  });
});

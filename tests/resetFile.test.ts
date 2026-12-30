import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { historyCase, random } from '../scripts/verification/resets/generate';
import { network as fromCase } from '../scripts/verification/resets/adapter';
import { absoluteWindow, solve } from '../src/engine';
import { parseJson, serialise } from '../src/persistence/schema';
import { KEY, load, REJECTED_KEY } from '../src/persistence/storage';

const fixture = (version: number) => readFileSync(new URL(`./fixtures/v${version}-case.json`, import.meta.url), 'utf8');
const loaded = (text: string) => {
  const result = parseJson(text);
  if (!result.ok) throw new Error(result.error);
  return result.network;
};

type File = {
  version: number;
  events: { id: string; name: string }[];
  clocks: Record<string, unknown>[];
  statements: { id: string; relation: Record<string, unknown> }[];
};
const changed = (change: (file: File) => void, from = 4) => {
  const file = JSON.parse(fixture(from)) as File;
  change(file);
  return parseJson(JSON.stringify(file));
};
const relation = (file: File, id: string) => file.statements.find((s) => s.id === id)!.relation;
const resetsOf = (file: File) => file.clocks[0]!.resets as Record<string, unknown>[];

describe('files of every version', () => {
  it.each([1, 2, 3, 4])('loads version %i and writes it back byte for byte', (version) => {
    const text = fixture(version);
    expect(serialise(loaded(text))).toBe(text.trimEnd());
  });

  it('keeps everything a reset file says', () => {
    const network = loaded(fixture(4));
    expect(network.clocks[0]!.resets).toEqual([
      { id: 'r1', event: 'e2', drift: { seconds: 30, per: 'day' }, reason: 'Put right from the radio pips' },
      { id: 'r2', event: 'e6' },
    ]);
    const said = Object.fromEntries(network.statements.map((s) => [s.id, s.relation]));
    expect(said.s2).toEqual({ kind: 'within', event: 'e2', min: 3420, max: 3900 });
    expect(said.s3).toMatchObject({ at: 'start', epoch: 'r1' });
    expect(said.s4).toMatchObject({ at: 'end' });
    expect(said.s4).not.toHaveProperty('epoch');
    expect(said.s8).toMatchObject({ epoch: null });
    expect(said.s9).toMatchObject({ epoch: 'r2' });
    // The answers come from the file alone.
    expect(absoluteWindow(solve(network), 'e1').status).toBe('absolute');
  });

  it('gives the same answers after a round trip, for many reset histories', () => {
    const r = random(5);
    for (let i = 0; i < 60; i++) {
      const network = fromCase(historyCase(r, i % 2 ? 'none' : 'wrong side', i % 3 === 0).case);
      const again = loaded(serialise(network));
      expect(again).toEqual(network);
      for (const { id } of network.events) expect(absoluteWindow(solve(again), id)).toEqual(absoluteWindow(solve(network), id));
    }
  });
});

describe('which version is written', () => {
  const versionOf = (text: string) => (JSON.parse(text) as File).version;
  const plain = loaded(fixture(2));

  it('is 4 for anything a version 3 reader would drop', () => {
    const clock = plain.clocks[0]!.id;
    const [event] = plain.events;
    const written = (add: object) =>
      versionOf(serialise({ ...plain, statements: [{ id: 'n1', description: '', enabled: true, origin: 'user', relation: add as never }] }));
    expect(written({ kind: 'offset', clock, min: 0, max: 0, epoch: null })).toBe(4);
    expect(written({ kind: 'offset', clock, min: 0, max: 0, at: 'start' })).toBe(4);
    expect(written({ kind: 'within', event: event!.id, min: 0, max: null })).toBe(4);
    expect(written({ kind: 'offset', clock, min: 0, max: 0, at: 5 })).toBe(3);
    expect(written({ kind: 'offset', clock, min: 0, max: 0 })).toBe(2);
    const reset = { ...plain.clocks[0]!, resets: [{ id: 'r1', event: event!.id }] };
    expect(versionOf(serialise({ ...plain, clocks: [reset] }))).toBe(4);
  });

  it('holds an interval even when there are no clocks', () => {
    const network = {
      events: [{ id: 'e1', name: 'Door' }],
      clocks: [],
      statements: [{ id: 's1', description: '', enabled: true, origin: 'user' as const, relation: { kind: 'within' as const, event: 'e1', min: 1, max: 2 } }],
    };
    expect(versionOf(serialise(network))).toBe(4);
    expect(loaded(serialise(network))).toEqual(network);
  });
});

describe('refusing what cannot be read safely', () => {
  it('refuses reset data in a file that claims an older version', () => {
    const only: ((file: File) => void)[] = [
      (f) => (f.clocks[0]!.resets = []),
      (f) => (f.clocks[0]!.resets = [{ id: 'r1', event: 'e1' }]),
      (f) => (f.statements[0]!.relation.epoch = null),
      (f) => (f.statements[0]!.relation = { kind: 'within', event: 'e1', min: 0, max: 1 }),
    ];
    for (const version of [1, 2, 3]) expect(changed((f) => (f.version = version))).toMatchObject({ ok: false });
    for (const change of only) expect(changed(change, 3)).toMatchObject({ ok: false, error: expect.stringMatching(/version 4/) });
  });

  it('refuses versions it does not know', () => {
    for (const version of [0, 5, '4']) {
      expect(changed((f) => (f.version = version as number))).toEqual({ ok: false, error: 'Unsupported file version.' });
    }
  });

  it.each<[string, (file: File) => void]>([
    ['a reset at a missing event', (f) => (resetsOf(f)[0]!.event = 'e99')],
    ['two resets at one event', (f) => (resetsOf(f)[1]!.event = 'e2')],
    ['two resets with one id', (f) => (resetsOf(f)[1]!.id = 'r1')],
    ['one reset id on two clocks', (f) => (f.clocks[1]!.resets = [{ id: 'r1', event: 'e3' }])],
    ['resets that are not a list', (f) => (f.clocks[0]!.resets = { id: 'r1' })],
    ['a reset that is not an object', (f) => (f.clocks[0]!.resets = ['r1'])],
    ['a reset without an id', (f) => delete resetsOf(f)[0]!.id],
    ['a reason that is not text', (f) => (resetsOf(f)[0]!.reason = 7)],
    ['a drift rate that is not one', (f) => (resetsOf(f)[0]!.drift = { seconds: -1, per: 'day' })],
    ['a reading after a reset the clock never had', (f) => (relation(f, 's6').epoch = 'r9')],
    ['a reading after another clock’s reset', (f) => (relation(f, 's11').epoch = 'r1')],
    ['an unknown side for a clock never reset', (f) => (relation(f, 's11').epoch = null)],
    ['a start for the first part', (f) => (relation(f, 's4').at = 'start')],
    ['an end for the last part', (f) => Object.assign(relation(f, 's3'), { at: 'end', epoch: 'r2' })],
    ['an end of an unknown part', (f) => (relation(f, 's4').epoch = null)],
    ['an interval the wrong way round', (f) => (relation(f, 's2').max = 0)],
    ['an interval with no ends', (f) => Object.assign(relation(f, 's2'), { min: null, max: null })],
    ['a reset that went missing', (f) => delete f.clocks[0]!.resets],
  ])('rejects %s', (_, change) => {
    expect(changed(change).ok).toBe(false);
  });

  it('rejects a file cut short, and keeps a saved case it cannot read', () => {
    const text = fixture(4);
    for (const length of [10, 500, text.length - 3]) expect(parseJson(text.slice(0, length))).toEqual({ ok: false, error: 'File is not valid JSON.' });
    const data: Record<string, string> = { [KEY]: text.replace('"version": 4', '"version": 9') };
    const result = load({ getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) });
    expect(result.warning).toMatch(/Unsupported file version/);
    expect(data[REJECTED_KEY]).toBe(data[KEY]);
  });
});

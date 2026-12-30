import { describe, expect, it } from 'vitest';
import { absoluteWindow } from '../src/engine';
import { createAppStore } from '../src/state/store';

const memory = () => {
  const data: Record<string, string> = {};
  return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
};

describe('store', () => {
  it('adds, contradicts, disables, removes and reloads', () => {
    const storage = memory();
    const store = createAppStore(storage);
    const s = () => store.getState();
    s().addEvent('A');
    s().addEvent('B');
    expect(s().addEvent('   ')).toMatch(/name/);
    expect(s().addStatement({ kind: 'at', event: 'e1', time: 60 }, 'A at one')).toBeNull();
    s().addStatement({ kind: 'between', reference: 'e1', target: 'e2', min: 5, max: 10 }, '');
    expect(s().network.statements[1]!.description).toBe('B is 5 min to 10 min after A');
    expect(absoluteWindow(s().solution, 'e2')).toEqual({ status: 'absolute', bounds: { min: 65, max: 70 } });

    s().addStatement({ kind: 'before', first: 'e2', second: 'e1' }, 'B first');
    expect(s().solution.consistent).toBe(false);
    s().setEnabled('s3', false);
    expect(s().solution.consistent).toBe(true);

    expect(createAppStore(storage).getState().network).toEqual(s().network);
    s().removeEvent('e2');
    expect(s().network.statements.map((x) => x.id)).toEqual(['s1']);
  });
});

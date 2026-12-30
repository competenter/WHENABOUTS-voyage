import { describe, expect, it } from 'vitest';
import { absoluteWindow, relativeWindow } from '../src/engine';
import { commitDrag, previewDrag, startDrag, type DragMode, type DragSession } from '../src/interaction/drag';
import { at, between, difference, network } from './helpers';

const absolute: DragMode = { kind: 'absolute' };
const base = () => network(['A', 'B', 'C'], [at('A', 600), between('A', 'B', 10, 20), between('B', 'C', 5, 15)]);

function start(n: ReturnType<typeof base>, id: string, mode: DragMode = absolute): DragSession {
  const result = startDrag(n, id, mode);
  if (!result.ok) throw new Error(result.reason);
  return result.session;
}

describe('dragging', () => {
  it('recalculates the other windows while the event is pinned', () => {
    const n = base();
    const preview = previewDrag(n, start(n, 'B'), 612);
    expect(preview.valid).toBe(true);
    if (!preview.valid) return;
    expect(absoluteWindow(preview.solution, 'C')).toEqual({ status: 'absolute', bounds: { min: 617, max: 627 } });
  });

  it('explains an invalid position', () => {
    const n = base();
    const preview = previewDrag(n, start(n, 'B'), 625);
    expect(preview.valid).toBe(false);
    if (preview.valid) return;
    expect(preview.conflict.statementIds).toContain('s2');
    expect(commitDrag(n, start(n, 'B'), 625)).toBeNull();
  });

  it('never modifies the original statements, previewing or committing', () => {
    const n = base();
    const snapshot = structuredClone(n);
    const session = start(n, 'B');
    previewDrag(n, session, 612);
    previewDrag(n, session, 999);
    const next = commitDrag(n, session, 612)!;
    expect(n).toEqual(snapshot);
    expect(next.statements.slice(0, 3)).toEqual(snapshot.statements);
    expect(next.statements[3]).toMatchObject({ id: 's4', origin: 'drag', relation: { kind: 'at', event: 'B', time: 612 } });
  });

  it('replaces its own earlier pin instead of stacking pins', () => {
    const first = commitDrag(base(), start(base(), 'B'), 612)!;
    const session = start(first, 'B');
    expect(session.replaced.map((s) => s.id)).toEqual(['s4']);
    expect(session.allowed).toEqual({ min: 610, max: 620 });
    const second = commitDrag(first, session, 618)!;
    expect(second.statements.filter((s) => s.origin === 'drag').map((s) => s.relation)).toEqual([at('B', 618)]);
  });

  it('pins relative offsets in an unanchored group without inventing clock times', () => {
    const n = network(['A', 'B', 'C'], [between('A', 'B', 10, 20), difference('B', 'C', 0, 5)]);
    const mode: DragMode = { kind: 'relative', referenceId: 'A' };
    const session = start(n, 'B', mode);
    expect(session.allowed).toEqual({ min: 10, max: 20 });
    const next = commitDrag(n, session, 14)!;
    expect(next.statements.some((s) => s.relation.kind === 'at')).toBe(false);
    const preview = previewDrag(n, session, 14);
    if (!preview.valid) throw new Error('expected valid');
    expect(absoluteWindow(preview.solution, 'C')).toEqual({ status: 'unanchored' });
    expect(relativeWindow(preview.solution, 'A', 'C')).toEqual({ status: 'related', bounds: { min: 14, max: 19 } });
  });

  it('refuses to move the reference event or a contradicted group', () => {
    expect(startDrag(base(), 'A', { kind: 'relative', referenceId: 'A' }).ok).toBe(false);
    const broken = network(['A', 'B'], [at('A', 0), difference('A', 'B', 5, null), difference('A', 'B', null, 1)]);
    expect(startDrag(broken, 'B', absolute).ok).toBe(false);
  });
});

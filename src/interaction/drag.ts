// What-if dragging, with no React. The network passed in is never modified.
import {
  absoluteWindow,
  nextId,
  normalForm,
  ORIGIN,
  relativeWindow,
  solve,
  tighten,
  type Bounds,
  type Conflict,
  type EventId,
  type Network,
  type Relation,
  type Solution,
  type Statement,
} from '../engine';
import { dragWording, namesIn } from './wording';

export type DragMode = { kind: 'absolute' } | { kind: 'relative'; referenceId: EventId };

export interface DragSession {
  eventId: EventId;
  mode: DragMode;
  /** The network without earlier drag pins that a commit would replace. */
  base: Network;
  solution: Solution;
  replaced: Statement[];
  /** Every value in here is consistent with base; every value outside is not. */
  allowed: Bounds;
}

export type StartResult = { ok: true; session: DragSession } | { ok: false; reason: string };

export type Preview =
  | { valid: true; value: number; solution: Solution }
  | { valid: false; value: number; conflict: Conflict; network: Network };

const referenceOf = (mode: DragMode) => (mode.kind === 'absolute' ? ORIGIN : mode.referenceId);

export function startDrag(network: Network, eventId: EventId, mode: DragMode): StartResult {
  const reference = referenceOf(mode);
  if (reference === eventId) {
    return { ok: false, reason: 'This event is the zero point of the group, so moving it changes nothing.' };
  }
  const replaced = network.statements.filter((s) => {
    if (s.origin !== 'drag' || !s.enabled) return false;
    const form = normalForm(s.relation);
    return form.target === eventId && form.reference === reference;
  });
  const base = { ...network, statements: network.statements.filter((s) => !replaced.includes(s)) };
  const solution = solve(base);

  let allowed: Bounds;
  if (mode.kind === 'absolute') {
    const window = absoluteWindow(solution, eventId);
    if (window.status === 'conflicted') return { ok: false, reason: 'Resolve the contradiction first.' };
    allowed = window.status === 'absolute' ? window.bounds : { min: null, max: null };
  } else {
    const window = relativeWindow(solution, mode.referenceId, eventId);
    if (window.status === 'conflicted') return { ok: false, reason: 'Resolve the contradiction first.' };
    allowed = window.status === 'related' ? window.bounds : { min: null, max: null };
  }
  return { ok: true, session: { eventId, mode, base, solution, replaced, allowed } };
}

export function pinStatement(network: Network, session: DragSession, value: number): Statement {
  const { eventId, mode } = session;
  const relation: Relation =
    mode.kind === 'absolute'
      ? { kind: 'at', event: eventId, time: value }
      : { kind: 'difference', reference: mode.referenceId, target: eventId, min: value, max: value };
  // Keys in the order a saved file is read back in, so that two tabs compare alike.
  return {
    id: nextId('s', network.statements),
    description: dragWording(relation, namesIn(network))!,
    relation,
    enabled: true,
    origin: 'drag',
  };
}

export function previewDrag(network: Network, session: DragSession, value: number): Preview {
  const pin = pinStatement(network, session, value);
  const solution = tighten(session.solution, pin);
  if (solution) return { valid: true, value, solution };

  const trial = { ...session.base, statements: [...session.base.statements, pin] };
  const full = solve(trial);
  const node = full.graph.index.get(session.eventId)!;
  const conflict = full.components[full.componentOf[node]!]!.conflict;
  if (!conflict) return { valid: true, value, solution: full };
  return { valid: false, value, conflict, network: trial };
}

/** A new network with the pin added, or null if that position is impossible. */
export function commitDrag(network: Network, session: DragSession, value: number): Network | null {
  if (!previewDrag(network, session, value).valid) return null;
  const pin = pinStatement(network, session, value);
  const statements = network.statements.filter((s) => !session.replaced.includes(s));
  return { ...network, statements: [...statements, pin] };
}

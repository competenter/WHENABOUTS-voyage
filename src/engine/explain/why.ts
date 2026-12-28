// Why one window is what it is, in any solved case: the case as it stands or a
// what-if. Everything is read from the solution given, never worked out from
// another case. See docs/design/what-if-explanations.md.
import type { ResetSide } from '../compile/compile';
import { clockKeyOf, clockNode, flip, isClockNode } from '../domain/clocks';
import { allEpochs, displayAt, epochOf, isUnassigned } from '../domain/epochs';
import { relationEvents } from '../domain/relations';
import { ORIGIN, type Bounds, type ClockId, type DriftRate, type EventId, type Network, type ResetId, type StatementId } from '../domain/types';
import type { Solution } from '../solve/solve';
import { absoluteWindow, relativeWindow, type AbsoluteWindow } from '../solve/windows';
import type { Conflict } from './conflict';
import { boundChain, type BoundChain, type Side } from './window';

/** Why a statement takes no part in any time. */
export type Unused =
  /** Switched off, which in a what-if includes the statement left out. */
  | 'off'
  /** It is not known which side of a reset it is from. */
  | 'unplaced'
  /** Its part of a clock contradicts itself. */
  | 'clash'
  /** Something about a reset does not fit. */
  | 'reset'
  /** Its group of events contradicts itself. */
  | 'conflict';

export function unusedReasons(network: Network, solution: Solution): Map<StatementId, Unused> {
  const { graph, componentOf, components, clashes } = solution;
  const reasons = new Map<StatementId, Unused>();
  const inClash = new Set(clashes.flatMap((c) => c.unused));
  const withheld = new Set(graph.withheld);
  const sound = (node: string) => {
    const i = graph.index.get(node);
    return i === undefined || i === 0 || components[componentOf[i]!]!.consistent;
  };
  for (const { id, enabled, relation } of network.statements) {
    const key = epochOf(relation);
    const about = [...relationEvents(relation), ...(key === null ? [] : [clockNode(key)])];
    if (!enabled) reasons.set(id, 'off');
    else if (isUnassigned(relation)) reasons.set(id, 'unplaced');
    else if (inClash.has(id)) reasons.set(id, 'clash');
    else if (withheld.has(id)) reasons.set(id, 'reset');
    else if (!about.every(sound)) reasons.set(id, 'conflict');
  }
  return reasons;
}

/** What limits a window from the side that has no limit. */
export interface OpenSide {
  /** Events it is known to come after, or before. None of them has a limit on that side either. */
  events: EventId[];
  /** Parts of clocks, with a steady error, whose error would give a limit if it had one. */
  clocks: string[];
}

export interface WindowSide {
  chain: BoundChain | null;
  /** Present where there is a window but no limit on this side. */
  open: OpenSide | null;
}

export interface ClockUse {
  /** The epoch's key, which for a clock never reset is the clock's id. */
  key: string;
  clockId: ClockId;
  rate: DriftRate | null;
  /** What is said of this part cannot all be true. Only what it showed at a reset may still be used. */
  contradicted: boolean;
  /** Minutes ahead throughout, for a clock that keeps steady time. */
  ahead: Bounds | null;
  /** The chains that limit that error, which name what narrows it. */
  narrowedBy: BoundChain[];
}

export interface ResetUse {
  clockId: ClockId;
  resetId: ResetId;
  event: EventId;
  /** When it happened, as far as this case can tell. */
  time: AbsoluteWindow;
  /** Readings of the moment of the reset that are in use, on each side. */
  shownBefore: StatementId[];
  shownAfter: StatementId[];
  /** Sides whose order is not relied on. */
  setAside: ResetSide[];
}

export type WhyStatus =
  | 'bounded'
  /** Nothing ties it to a clock time. */
  | 'unanchored'
  /** Nothing connects the two events. */
  | 'unlinked'
  | 'conflicted';

export interface WindowWhy {
  /** ORIGIN for a clock time, or the event it is measured from. */
  referenceId: string;
  eventId: EventId;
  status: WhyStatus;
  bounds: Bounds;
  earliest: WindowSide;
  latest: WindowSide;
  conflicts: Conflict[];
  /** The events that statements in use connect it with, itself included. */
  group: EventId[];
  clocks: ClockUse[];
  resets: ResetUse[];
  unused: { statementId: StatementId; why: Unused }[];
}

/** The parts of clocks a chain passes through or drifts in. */
export function chainClocks(chain: BoundChain | null): string[] {
  const found = (chain?.steps ?? []).flatMap((step) => [
    ...[step.from, step.to].filter(isClockNode).map(clockKeyOf),
    ...(step.drift ? [step.drift.key] : []),
  ]);
  return [...new Set(found)];
}

const reachable = (solution: Solution, from: number, side: Side): OpenSide => {
  const { nodes } = solution.graph;
  const n = nodes.length;
  const found = nodes.filter((_, to) => {
    if (to === 0 || to === from) return false;
    return solution.distances[side === 'earliest' ? from * n + to : to * n + from]! < Infinity;
  });
  return {
    events: found.filter((node) => !node.startsWith('@')),
    clocks: found.filter(isClockNode).map(clockKeyOf),
  };
};

function sideOf(solution: Solution, referenceId: string, eventId: EventId, side: Side, limit: number | null): WindowSide {
  const chain = limit === null ? null : boundChain(solution, referenceId, eventId, side);
  if (limit !== null) return { chain, open: null };
  // For a clock time, only what the event itself is linked to says what is
  // missing. A gap between two events has no such single thing to name.
  const open = referenceId === ORIGIN ? reachable(solution, solution.graph.index.get(eventId)!, side) : { events: [], clocks: [] };
  return { chain, open };
}

function resetUses(
  network: Network,
  solution: Solution,
  unused: ReadonlyMap<StatementId, Unused>,
  keys: ReadonlySet<string>,
  events: ReadonlySet<EventId>,
): ResetUse[] {
  // In one pass over the statements: a long history has many resets to ask about.
  const clocks = new Map(network.clocks.map((c) => [c.id, c]));
  const displays = new Map<string, StatementId[]>();
  for (const { id, relation } of network.statements) {
    if (unused.has(id) || relation.kind !== 'reading') continue;
    const display = displayAt(clocks.get(relation.clock)!, relation);
    if (!display) continue;
    const at = `${relation.clock} ${display.reset.id} ${display.side}`;
    const found = displays.get(at);
    if (found) found.push(id);
    else displays.set(at, [id]);
  }
  return network.clocks.flatMap((clock) =>
    (clock.resets ?? []).flatMap((reset, i): ResetUse[] => {
      const beside = [i === 0 ? clock.id : `${clock.id}@${clock.resets![i - 1]!.id}`, `${clock.id}@${reset.id}`];
      if (!events.has(reset.event) && !beside.some((key) => keys.has(key))) return [];
      const shown = (side: ResetSide) => displays.get(`${clock.id} ${reset.id} ${side}`) ?? [];
      const setAside = solution.graph.breaks.flatMap((b) =>
        b.parts.filter((p) => p.clockId === clock.id && p.resetId === reset.id).map((p) => p.side),
      );
      return [
        {
          clockId: clock.id,
          resetId: reset.id,
          event: reset.event,
          time: absoluteWindow(solution, reset.event),
          shownBefore: shown('before'),
          shownAfter: shown('after'),
          setAside: [...new Set(setAside)],
        },
      ];
    }),
  );
}

/**
 * Everything the preview and the case say about one window. `referenceId` is
 * ORIGIN for a clock time. The case is only read.
 */
export function windowWhy(network: Network, solution: Solution, referenceId: string, eventId: EventId): WindowWhy {
  const window = referenceId === ORIGIN ? absoluteWindow(solution, eventId) : relativeWindow(solution, referenceId, eventId);
  const status: WhyStatus =
    window.status === 'conflicted'
      ? 'conflicted'
      : window.status === 'unanchored'
        ? 'unanchored'
        : window.status === 'independent'
          ? 'unlinked'
          : 'bounded';
  const bounds: Bounds = 'bounds' in window ? window.bounds : { min: null, max: null };
  const none: WindowSide = { chain: null, open: null };
  const earliest = status === 'bounded' ? sideOf(solution, referenceId, eventId, 'earliest', bounds.min) : none;
  const latest = status === 'bounded' ? sideOf(solution, referenceId, eventId, 'latest', bounds.max) : none;

  const { index } = solution.graph;
  const componentOf = (node: string) => solution.components[solution.componentOf[index.get(node)!]!]!;
  const own = [eventId, ...(referenceId === ORIGIN ? [] : [referenceId])];
  const group = componentOf(eventId).eventIds;
  const conflicts = [...new Set(own.flatMap((id) => componentOf(id).conflict ?? []))];

  // Where there is no window, the whole group is what is missing something.
  const scope = new Set(status === 'bounded' ? own : [...own, ...group]);
  const reasons = unusedReasons(network, solution);
  // A clock that read it and then contradicts itself is why it has no time from that clock.
  const read = network.statements.flatMap((s) => {
    const reason = reasons.get(s.id);
    if (s.relation.kind !== 'reading' || !scope.has(s.relation.event) || (reason && reason !== 'clash')) return [];
    return epochOf(s.relation) ?? [];
  });
  const chains = [earliest.chain, latest.chain];
  const keys = new Set([
    ...read,
    ...chains.flatMap(chainClocks),
    ...[earliest.open, latest.open].flatMap((o) => o?.clocks ?? []),
  ]);
  const tied = new Set(chains.flatMap((chain) => chain?.steps.flatMap((s) => (s.tie ? [s.tie.resetId] : [])) ?? []));

  const epochs = allEpochs(network.clocks);
  const clocks = epochs
    .filter((e) => keys.has(e.key))
    .map(({ key, clockId, drift }): ClockUse => {
      const node = clockNode(key);
      const correction = drift ? null : absoluteWindow(solution, node);
      return {
        key,
        clockId,
        rate: drift,
        contradicted: solution.clashes.some((clash) => clash.epoch === key),
        ahead: correction?.status === 'absolute' ? flip(correction.bounds) : null,
        narrowedBy:
          correction?.status === 'absolute'
            ? (['earliest', 'latest'] as const).flatMap((side) => boundChain(solution, ORIGIN, node, side) ?? [])
            : [],
      };
    });

  const resetEvents = new Set(
    network.clocks.flatMap((c) => c.resets ?? []).flatMap((r) => (tied.has(r.id) || scope.has(r.event) ? [r.event] : [])),
  );
  const resets = resetUses(network, solution, reasons, keys, resetEvents);

  const near = new Set([...scope, ...resets.map((r) => r.event)]);
  const unused = network.statements.flatMap(({ id, relation }) => {
    const why = reasons.get(id);
    if (!why) return [];
    const key = epochOf(relation);
    const about = relationEvents(relation).some((e) => near.has(e)) || (key !== null && keys.has(key));
    return about ? [{ statementId: id, why }] : [];
  });

  return { referenceId, eventId, status, bounds, earliest, latest, conflicts, group, clocks, resets, unused };
}

const known = new WeakMap<Network, Map<string, WindowWhy>>();

/**
 * As windowWhy, worked out once. Every change to a case makes a new network
 * object, so nothing kept here can outlive what it was worked out from. A
 * network must only ever be given with its own solution.
 */
export function keptWhy(network: Network, solution: Solution, referenceId: string, eventId: EventId): WindowWhy {
  let kept = known.get(network);
  if (!kept) known.set(network, (kept = new Map()));
  const name = `${referenceId}\n${eventId}`;
  let why = kept.get(name);
  if (!why) kept.set(name, (why = windowWhy(network, solution, referenceId, eventId)));
  return why;
}

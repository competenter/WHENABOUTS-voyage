// What is said about why: what differs between the explanations of one window in
// the case and in a what-if, and why each suspect is one. No React.
import {
  unusedReasons,
  type BoundChain,
  type Network,
  type ResetSide,
  type Side,
  type Solution,
  type StatementId,
  type SuspectGround,
  type Trouble,
  type WindowWhy,
} from '../engine';
import { statementsOf } from '../engine';

const GROUNDS: Record<SuspectGround, string> = {
  loop: 'it is one of the statements that cannot all be true together',
  contested: 'it disagrees with another statement about the same clock',
  filed: 'as filed, it cannot be on that side of the reset with the others filed as they are',
  display: 'it is what the clock showed at the reset, on a side that does not fit',
  part: 'what the clock showed at the reset cannot be true beside what is said of this part of its history, this included',
  time: 'it says when the reset happened, and the clash rests on that',
  error: 'it says how far out the clock was, in a part that takes part in the clash',
  alone: 'without it, what is said about the reset could all hold',
  // Not "no one statement explains it": the search for one keeps each statement's
  // place in the order, and does not try readings of the reset, so it can miss one.
  beside: 'it is said of a part of the clock beside the reset, so it is set aside with the rest of that part',
  misdated: 'it says when a reset happened, and part of the clock cannot be true with that',
};

export function groundText(ground: SuspectGround, trouble: Trouble, only: boolean): string {
  if (ground === 'loop' && only && trouble.kind === 'group') return 'this is one of them';
  return GROUNDS[ground];
}

/** The order a reset puts things in, on one side of it. */
export interface TieUse {
  clockId: string;
  resetId: string;
  side: ResetSide;
}

const tieName = ({ clockId, resetId, side }: TieUse) => `${clockId} ${resetId} ${side}`;

export const cited = (chain: BoundChain | null): StatementId[] => [...new Set((chain?.steps ?? []).flatMap(statementsOf))];

const ties = (chain: BoundChain | null): TieUse[] => [
  ...new Map((chain?.steps ?? []).flatMap((s) => (s.tie ? [[tieName(s.tie), s.tie] as const] : []))).values(),
];

export type LimitChange =
  /** No limit on this side either way. */
  | 'none'
  | 'same'
  | 'tighter'
  | 'looser'
  | 'gained'
  | 'lost';

export interface SideChange {
  side: Side;
  change: LimitChange;
  /** Cited in the what-if, and not in use in the case as it stands. */
  restored: StatementId[];
  /** Cited for the case as it stands, and not in use in the what-if. */
  dropped: StatementId[];
  restoredTies: TieUse[];
  droppedTies: TieUse[];
  /** The same limit, reached through other statements. */
  rerouted: boolean;
}

export interface Case {
  network: Network;
  solution: Solution;
  why: WindowWhy;
}

/** Whether a case goes by an order: its side is not set aside, and the time of its reset is not contradicted. */
function reliesOn({ network, solution }: Case): (tie: TieUse) => boolean {
  const aside = new Set(solution.graph.breaks.flatMap((b) => b.parts.map(tieName)));
  const { index } = solution.graph;
  return (tie) => {
    const { event } = network.clocks.find((c) => c.id === tie.clockId)!.resets!.find((r) => r.id === tie.resetId)!;
    return !aside.has(tieName(tie)) && solution.components[solution.componentOf[index.get(event)!]!]!.consistent;
  };
}

export function sideChanges(now: Case, then: Case): SideChange[] {
  const unused = { now: unusedReasons(now.network, now.solution), then: unusedReasons(then.network, then.solution) };
  const relied = { now: reliesOn(now), then: reliesOn(then) };

  return (['earliest', 'latest'] as const).map((side) => {
    const end = side === 'earliest' ? 'min' : 'max';
    const [a, b] = [now.why.bounds[end], then.why.bounds[end]];
    const [before, after] = [now.why[side].chain, then.why[side].chain];
    const tighter = a !== null && b !== null && (side === 'earliest' ? b > a : b < a);
    const change: LimitChange =
      a === null ? (b === null ? 'none' : 'gained') : b === null ? 'lost' : a === b ? 'same' : tighter ? 'tighter' : 'looser';
    const [was, is] = [cited(before), cited(after)];
    return {
      side,
      change,
      restored: is.filter((id) => unused.now.has(id)),
      dropped: was.filter((id) => unused.then.has(id)),
      restoredTies: ties(after).filter((t) => !relied.now(t)),
      droppedTies: ties(before).filter((t) => !relied.then(t)),
      rerouted: change === 'same' && [...was].sort().join() !== [...is].sort().join(),
    };
  });
}

/** Where a statement stands, seen from one of the two explanations. */
export type Standing =
  /** Behind both answers for this window. */
  | 'both'
  /** Behind this one only, though the other case uses it too. */
  | 'this'
  /** Left out in the what-if. */
  | 'excluded'
  /** Not in use in the other case. */
  | 'aside';

export function standing(id: StatementId, other: Case, excluded: StatementId): Standing {
  if (id === excluded) return 'excluded';
  if (unusedReasons(other.network, other.solution).has(id)) return 'aside';
  const elsewhere = [...cited(other.why.earliest.chain), ...cited(other.why.latest.chain)];
  return elsewhere.includes(id) ? 'both' : 'this';
}

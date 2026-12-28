// Exhaustive search over small cases: try every assignment of whole minutes and
// keep those the statements allow. Uses only the checker's meaning of each one.
import { clockOf, greatest, holds, nodesOf, ORIGIN, shownApart, type Case, type Statement } from './meaning';
import { sightings } from './reference';

export interface Enumeration {
  feasible: boolean;
  /** greatest[a][b] is the largest t[b] - t[a] seen. */
  greatest: number[][];
}

/** nodes[0] is the origin, held at 0. */
export function enumerate(nodes: string[], statements: Statement[], range: number): Enumeration {
  const n = nodes.length;
  const greatest = nodes.map(() => new Array<number>(n).fill(-Infinity));
  const times = new Array<number>(n).fill(0);
  const value = (node: string) => times[nodes.indexOf(node)]!;
  // Each statement is checked as soon as both of its nodes have a value.
  const due = nodes.map(() => [] as Statement[]);
  for (const s of statements) due[Math.max(...nodesOf(s.relation).map((node) => nodes.indexOf(node)))]!.push(s);

  let feasible = false;
  // Statements about nodes outside this search are the caller's mistake.
  if (statements.some((s) => nodesOf(s.relation).some((node) => !nodes.includes(node)))) throw new Error('unknown node');
  const visit = (depth: number) => {
    if (depth === n) {
      feasible = true;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) greatest[i]![j] = Math.max(greatest[i]![j]!, times[j]! - times[i]!);
      return;
    }
    for (let t = -range; t <= range; t++) {
      times[depth] = t;
      if (due[depth]!.every((s) => holds(s.relation, value))) visit(depth + 1);
    }
  };
  visit(1);
  return { feasible, greatest };
}

/**
 * The same for clocks that drift: every history with true times in steps of
 * 1/`steps` of a minute, and displays in half steps because half a minute of
 * drift a minute puts them there. Nothing is assumed about how the limits
 * combine. Gaps are in minutes; -Infinity where no history was found.
 */
const FINER = 2;

export function enumerateDrift(c: Case, statements: Statement[], steps: number, range: number) {
  const drifting = Object.keys(c.rates ?? {});
  const clocks = drifting.map((clock) => ({ rate: c.rates![clock]!, ...sightings(statements, clock) }));
  const seen = clocks.flatMap(({ seen: own, always, rate }, clock) => own.map((s) => ({ ...s, clock, always, rate })));
  // A clock's standing limits must allow some error, whether or not it was seen.
  if (clocks.some(({ always }) => always.some((a) => always.some((b) => a.min > b.max)))) return { feasible: false, greatest: () => -Infinity };
  const plain = statements.filter((s) => !drifting.includes(clockOf(s.relation) ?? ''));
  const nodes = [ORIGIN, ...new Set([...c.events, ...seen.map((s) => s.node)])];
  const at = new Map<string, number>([[ORIGIN, 0]]);
  const most = new Map<string, number>();
  const shown: { clock: number; time: number; display: number }[] = [];
  let feasible = false;

  const placeable = (node: string) =>
    plain.every(({ relation }) => {
      const [a, b] = nodesOf(relation);
      if (!at.has(a) || !at.has(b) || (a !== node && b !== node)) return true;
      const gap = at.get(b)! - at.get(a)!;
      return gap <= greatest(relation, a, b) * steps && 0 - gap <= greatest(relation, b, a) * steps;
    });

  /** Gives this node's sightings a display each, one after another, then moves on. */
  const display = (depth: number, own: typeof seen, i: number, then: () => boolean): boolean => {
    if (i === own.length) return then();
    const { clock, low, high, always, rate } = own[i]!;
    const time = at.get(nodes[depth]!)!;
    const from = FINER * Math.max(low * steps, time - 4 * range * steps, ...always.map((a) => a.min * steps + time));
    const to = FINER * Math.min(high * steps, time + 4 * range * steps, ...always.map((a) => a.max * steps + time));
    for (let d = from; d <= to; d++) {
      const fits = shown.every((other) => {
        if (other.clock !== clock) return true;
        const { least, most: greatestShown, scale } = shownApart(time - other.time, rate);
        const moved = (d - other.display) * scale;
        return moved >= FINER * least && moved <= FINER * greatestShown;
      });
      if (!fits) continue;
      shown.push({ clock, time, display: d });
      const found = display(depth, own, i + 1, then);
      shown.pop();
      if (found) return true;
    }
    return false;
  };

  /** True if some history was found with the times placed so far. */
  const visit = (depth: number): boolean => {
    if (depth === nodes.length) {
      feasible = true;
      for (const a of nodes) for (const b of nodes) {
        const key = `${a} ${b}`;
        most.set(key, Math.max(most.get(key) ?? -Infinity, at.get(b)! - at.get(a)!));
      }
      return true;
    }
    const node = nodes[depth]!;
    const own = seen.filter((s) => s.node === node);
    const [first, last] = own[0]?.moment ?? [-range, range];
    let any = false;
    for (let t = first * steps; t <= last * steps; t++) {
      at.set(node, t);
      // Every time must be tried; one way of filling in the displays is enough only for the last node.
      if (placeable(node) && allDisplays(depth, own)) any = true;
    }
    at.delete(node);
    return any;
  };

  /** Displays chosen earlier limit later ones, so every choice is followed through until the last node. */
  const allDisplays = (depth: number, own: typeof seen) => {
    if (depth === nodes.length - 1) return display(depth, own, 0, () => visit(depth + 1));
    let any = false;
    display(depth, own, 0, () => {
      if (visit(depth + 1)) any = true;
      return false;
    });
    return any;
  };

  visit(1);
  return { feasible, greatest: (from: string, to: string) => (most.get(`${from} ${to}`) ?? -Infinity) / steps };
}

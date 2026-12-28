// The truth for small cases, found without any graph, correction or formula for
// drift: try true times on a grid, then run each part of each clock forward
// through them and ask whether some error survives.
import { holds, ORIGIN, type Relation } from '../meaning';
import { allEpochs, clockOfStatement, displayOf, epochOfStatement, type ResetCase, type ResetStatement } from './model';

const PERIOD = { hour: 3600, day: 86_400, week: 604_800 };
const EPSILON = 1e-9;

/** What to leave out, for a case where something was set aside. */
export interface Left {
  statements?: ReadonlySet<string>;
  /** "r1 before", "r1 after", "r1 order". */
  ties?: ReadonlySet<string>;
  /** Resets whose moment is caught in a contradiction, so that nothing is ordered by them. */
  resets?: ReadonlySet<string>;
}

export interface Found {
  feasible: boolean;
  /** The largest t(b) - t(a) over every history found, or -Infinity. */
  greatest(a: string, b: string): number;
  /** One history, as times. */
  witness: Map<string, number> | null;
}

interface Sighting {
  /** A node whose time is the moment, or a fixed time. */
  at: string | number;
  low: number;
  high: number;
  /** `low` and `high` are of the error itself, not of the display. */
  error: boolean;
}

/** What a history has to satisfy. `range` and `steps` only set the times that are tried. */
function problem(c: ResetCase, range: number, steps: number, left: Left) {
  const statements = c.statements.filter((s) => s.enabled && !left.statements?.has(s.id) && !('clock' in s.relation && s.relation.epoch === null));
  const moment = (s: ResetStatement) => `moment ${s.id}`;
  const epochs = allEpochs(c);
  const tied = (reset: string, part: string) => !left.resets?.has(reset) && !left.ties?.has(`${reset} ${part}`);

  // What must be true of the times themselves.
  const needs: { nodes: string[]; holds: (t: (node: string) => number) => boolean }[] = [];
  const nodes: { name: string; choices: number[] }[] = [];
  const all = Array.from({ length: 2 * range * steps + 1 }, (_, i) => i / steps - range);
  for (const event of c.events) nodes.push({ name: event, choices: all });

  for (const s of statements) {
    if (clockOfStatement(s) !== null) continue;
    const r = s.relation;
    const relation: Relation =
      r.kind === 'within' ? { kind: 'difference', reference: ORIGIN, target: r.event, min: r.min, max: r.max } : (r as Relation);
    const named = Object.values(relation).filter((v): v is string => typeof v === 'string' && c.events.includes(v));
    needs.push({ nodes: named, holds: (t) => holds(relation, t) });
  }
  for (const clock of c.clocks) {
    const resets = (c.resets?.[clock] ?? []).filter((r) => !left.resets?.has(r.id));
    for (let i = 1; i < resets.length; i++) {
      const [a, b] = [resets[i - 1]!.event, resets[i]!.event];
      if (tied(resets[i]!.id, 'order')) needs.push({ nodes: [a, b], holds: (t) => t(a) <= t(b) });
    }
  }

  const parts = epochs.map((epoch) => {
    const sightings: Sighting[] = [];
    let least = -Infinity;
    let most = Infinity;
    /** Order: what was seen in this part is after the reset that began it, and before the one that ended it. */
    const order = (node: string | number) => {
      const pairs = [
        [epoch.begin, 'after', (t: number, reset: number) => t >= reset],
        [epoch.end, 'before', (t: number, reset: number) => t <= reset],
      ] as const;
      for (const [reset, side, test] of pairs) {
        if (!reset || !tied(reset.id, side)) continue;
        needs.push({
          nodes: typeof node === 'number' ? [reset.event] : [node, reset.event],
          holds: (t) => test(typeof node === 'number' ? node : t(node), t(reset.event)),
        });
      }
    };
    for (const s of statements) {
      if (epochOfStatement(s) !== epoch.key) continue;
      const r = s.relation;
      if (r.kind === 'reading') {
        sightings.push({ at: r.event, low: r.shown - r.early, high: r.shown + r.late, error: false });
        // A display at a reset says nothing about order beyond the order of the resets.
        if (!displayOf(c, s)) order(r.event);
      }
      if (r.kind === 'calibration') {
        const node = moment(s);
        const first = Math.ceil(Math.max(r.min, -4 * range) * steps);
        const last = Math.floor(Math.min(r.max, 4 * range) * steps);
        nodes.push({ name: node, choices: Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => (first + i) / steps) });
        sightings.push({ at: node, low: r.shown - r.early, high: r.shown + r.late, error: false });
        order(node);
      }
      if (r.kind === 'offset') {
        const min = r.min ?? -Infinity;
        const max = r.max ?? Infinity;
        if (r.at === undefined) {
          least = Math.max(least, min);
          most = Math.min(most, max);
        } else {
          const at = typeof r.at === 'number' ? r.at : (r.at === 'start' ? epoch.begin : epoch.end)!.event;
          // An error at a moment, as a display measured from that moment.
          sightings.push({ at, low: min, high: max, error: true });
          if (typeof at === 'number') order(at);
        }
      }
    }
    return { epoch, sightings, least, most };
  });

  /** Whether some error, drifting no faster than allowed, fits every sighting. */
  const survives = (t: (node: string) => number) =>
    parts.every(({ epoch, sightings, least, most }) => {
      if (least > most + EPSILON) return false;
      const slope = epoch.rate ? epoch.rate.seconds / PERIOD[epoch.rate.per] : 0;
      const seen = sightings
        .map((s) => {
          const time = typeof s.at === 'number' ? s.at : t(s.at);
          return { time, low: s.error ? s.low : s.low - time, high: s.error ? s.high : s.high - time };
        })
        .sort((a, b) => a.time - b.time);
      let low = least;
      let high = most;
      let now = seen[0]?.time ?? 0;
      for (const s of seen) {
        const drift = slope * (s.time - now);
        low = Math.max(least, s.low, low - drift);
        high = Math.min(most, s.high, high + drift);
        now = s.time;
        if (low > high + EPSILON) return false;
      }
      return true;
    });

  return { nodes, needs, survives };
}

/**
 * Whether these times are part of a whole history: they must keep every statement
 * and the order around each reset, and each part of each clock must have some
 * error at every sighting. A moment of a check is named "moment s1".
 */
export function admits(c: ResetCase, time: (node: string) => number, left: Left = {}): boolean {
  const { needs, survives } = problem(c, 0, 1, left);
  const t = (node: string) => (node === ORIGIN ? 0 : time(node));
  return needs.every((need) => need.holds(t)) && survives(t);
}

export function search(c: ResetCase, range: number, steps: number, left: Left = {}): Found {
  const { nodes, needs, survives } = problem(c, range, steps, left);
  const slot = new Map(nodes.map((n, i) => [n.name, i]));
  const due = [[], ...nodes.map(() => [] as typeof needs)] as (typeof needs)[];
  for (const need of needs) due[need.nodes.length > 0 ? Math.max(...need.nodes.map((n) => slot.get(n)!)) : 0]!.push(need);
  const times = new Array<number>(nodes.length).fill(0);
  const t = (node: string) => (node === ORIGIN ? 0 : times[slot.get(node)!]!);

  const events = [ORIGIN, ...c.events];
  const best = events.map(() => events.map(() => -Infinity));
  let witness: Map<string, number> | null = null;
  const visit = (depth: number) => {
    if (depth === nodes.length) {
      if (!survives(t)) return;
      witness ??= new Map(nodes.map((n, i) => [n.name, times[i]!]));
      const now = events.map(t);
      for (let i = 0; i < events.length; i++)
        for (let j = 0; j < events.length; j++) best[i]![j] = Math.max(best[i]![j]!, now[j]! - now[i]!);
      return;
    }
    for (const choice of nodes[depth]!.choices) {
      times[depth] = choice;
      if (due[depth]!.every((need) => need.holds(t))) visit(depth + 1);
    }
  };
  visit(0);
  return { feasible: witness !== null, greatest: (a, b) => best[events.indexOf(a)]![events.indexOf(b)]!, witness };
}

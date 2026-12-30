import { absoluteWindow, type Network, type Solution } from '../engine';
import { useApp } from './appStore';

const known = new WeakMap<Solution, boolean>();

/** Whether every time in the case is on day 1, so that naming the day would only be noise. */
function onOneDay(network: Network, solution: Solution): boolean {
  const kept = known.get(solution);
  if (kept !== undefined) return kept;
  const given = network.statements.flatMap(({ relation: r }) => {
    if (r.kind === 'at') return [r.time];
    if (r.kind === 'within') return [r.min, r.max];
    if (r.kind === 'reading') return [r.shown];
    if (r.kind === 'calibration') return [r.shown, r.min, r.max];
    return r.kind === 'offset' && typeof r.at === 'number' ? [r.at] : [];
  });
  const found = network.events.flatMap(({ id }) => {
    if (!solution.graph.index.has(id)) return [];
    const w = absoluteWindow(solution, id);
    return w.status === 'absolute' ? [w.bounds.min, w.bounds.max] : [];
  });
  const one = [...given, ...found].every((t) => t === null || (t >= 0 && t < 1440));
  known.set(solution, one);
  return one;
}

export const useOneDay = () => useApp((s) => onOneDay(s.network, s.solution));

const DAY = /(Day -?\d+ )(?=\d\d:\d\d)/;

/** What is left to see of a text once the days that go without saying are hidden. */
export function useSeen(): (text: string) => string {
  const one = useOneDay();
  return (text) => {
    let last = one ? 'Day 1 ' : '';
    return text.split(DAY).filter((part, i) => i % 2 === 0 || (part !== last && (last = part))).join('');
  };
}

/**
 * Text with times in it. A day that goes without saying is left for screen
 * readers only: the one day of a case, or the day just named.
 */
export function Said({ children }: { children: string }) {
  const one = useOneDay();
  let last = one ? 'Day 1 ' : '';
  return children.split(DAY).map((part, i) => {
    if (i % 2 === 0) return part;
    const same = part === last;
    last = part;
    return same ? (
      <span key={i} className="sr-only">
        {part}
      </span>
    ) : (
      part
    );
  });
}

export const Id = ({ id, look = '' }: { id: string; look?: string }) => <b className={`id ${look}`}>{id}</b>;

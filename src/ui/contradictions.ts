import { allEpochs, clockNode, troubles, type Network, type Solution, type StatementId } from '../engine';
import { replacesCase } from '../samples/scenarios';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';

export const contradictions = (solution: Solution) => troubles(solution).length;

/** Every statement named by a contradiction. */
export const clashing = (solution: Solution): Set<StatementId> =>
  new Set([
    ...solution.components.flatMap((c) => c.conflict?.statementIds ?? []),
    ...solution.clashes.flatMap((c) => c.contested),
    ...solution.graph.breaks.flatMap((b) => b.conflict.statementIds),
  ]);

/** Why each statement that is switched on has no effect. */
export const idle = (solution: Solution): Map<StatementId, string> =>
  new Map([
    ...solution.graph.withheld.map((id) => [id, 'it may be why something about a reset does not fit'] as const),
    ...solution.clashes.flatMap((c) => c.unused.map((id) => [id, 'its clock’s statements disagree'] as const)),
    ...solution.graph.unassigned.map((id) => [id, 'which side of a reset it was is not known'] as const),
  ]);

/** The last change, if it made a contradiction. Opening another case is not a change to this one. */
export function useIntroducedBy(): string | null {
  const lastChange = useApp((s) => s.lastChange);
  const before = useApp((s) => s.before);
  const solution = useApp((s) => s.solution);
  if (lastChange?.kind !== 'change' || replacesCase(lastChange.label)) return null;
  return before && contradictions(solution) > contradictions(before) ? lastChange.label : null;
}

/** For a case with clocks, what the last change, undo or redo did to its contradictions. */
export function useClockNews(): string | null {
  const network = useApp((s) => s.network);
  const lastChange = useApp((s) => s.lastChange);
  const before = useApp((s) => s.before);
  const solution = useApp((s) => s.solution);
  if (network.clocks.length === 0 || !lastChange || !before || replacesCase(lastChange.label)) return null;
  if (solution.consistent) return before.consistent ? null : 'No contradictions are left.';
  const name = namesIn(network);
  const fresh = solution.clashes.filter((c) => !before.clashes.some((old) => old.epoch === c.epoch));
  return (
    [
      lastChange.kind !== 'change' && contradictions(solution) > contradictions(before) && 'This brought back a contradiction.',
      ...fresh.map((c) => `The statements about ${name(clockNode(c.epoch))} now disagree, so none of them is in use.`),
      solution.graph.breaks.length > before.graph.breaks.length && 'Statements about a reset do not fit, so some are not in use.',
    ]
      .filter(Boolean)
      .join(' ') || null
  );
}

export const driftOf = (network: Network, key: string) => allEpochs(network.clocks).find((e) => e.key === key)?.drift;

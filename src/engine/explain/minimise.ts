/**
 * Deletion-based minimisation. Given an infeasible set, returns a subset that is
 * still infeasible and becomes feasible if any single member is removed.
 *
 * This is inclusion-minimal, NOT necessarily the smallest conflicting set.
 * One pass suffices because infeasibility is monotone: if a set was feasible
 * without x, every smaller set without x is feasible too.
 */
export function deletionMinimise<T>(items: readonly T[], isInfeasible: (subset: T[]) => boolean): T[] {
  let kept = [...items];
  for (const item of items) {
    const without = kept.filter((other) => other !== item);
    if (isInfeasible(without)) kept = without;
  }
  return kept;
}

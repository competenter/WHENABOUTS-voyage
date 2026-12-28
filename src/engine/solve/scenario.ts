// What the case would give with one statement left out. See docs/design/what-if.md.
import type { Network, StatementId } from '../domain/types';
import { solve, type Solution } from './solve';

/** The case with one statement switched on or off, as a new network. The one given is not changed. */
export function withEnabled(network: Network, statementId: StatementId, enabled: boolean): Network {
  return {
    ...network,
    statements: network.statements.map((s) => (s.id === statementId && s.enabled !== enabled ? { ...s, enabled } : s)),
  };
}

export interface Scenario {
  statementId: StatementId;
  network: Network;
  solution: Solution;
}

/**
 * Starts from the case as entered, not from what was solved, so that everything
 * set aside on suspicion is judged again. Only the one statement is left out, and
 * whatever still contradicts is found and set aside as in any other case.
 */
export function scenario(network: Network, statementId: StatementId): Scenario {
  const left = withEnabled(network, statementId, false);
  return { statementId, network: left, solution: solve(left) };
}

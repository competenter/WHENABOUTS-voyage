// What the application says about why, handed to the checker as plain data with
// the words it would show. ENGINE points it at a copy of the engine, with the
// two files of wording beside it, which is how faults are planted.
import type { BoundChain, Network, Solution } from '../../../src/engine';
import { network } from '../resets/adapter';
import type { ResetCase } from '../resets/model';
import type { Chain, Explainer, Explained, Side } from './check';

const engine = process.env.ENGINE ?? new URL('../../../src/engine/index.ts', import.meta.url).href;
const E: typeof import('../../../src/engine') = await import(engine);
const words: typeof import('../../../src/interaction/explanation') = await import(new URL('../interaction/explanation.ts', engine).href);
const why: typeof import('../../../src/interaction/reasons') = await import(new URL('../interaction/reasons.ts', engine).href);

/** One word for each node, so that a sentence can be read back. */
const name = (node: string) =>
  node.startsWith('@clock:') ? node.slice('@clock:'.length).replace('@', '__') : node.replace('@moment:', 'moment__');

/** Anything that writes to the case given to it throws. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

type Solved = { network: Network; solution: Solution };
const kept = new WeakMap<ResetCase, Map<string, Solved>>();

function solved(c: ResetCase, without: string | null): Solved {
  let known = kept.get(c);
  if (!known) kept.set(c, (known = new Map()));
  let found = known.get(without ?? '');
  if (!found) {
    if (without === null) {
      const net = frozen(network(c));
      found = { network: net, solution: E.solve(net) };
    } else {
      const { network, solution } = E.scenario(solved(c, null).network, without);
      found = { network: frozen(network), solution };
    }
    known.set(without ?? '', found);
  }
  return found;
}

function chainOf(net: Network, reference: string, chain: BoundChain): Chain {
  return {
    value: chain.value,
    steps: chain.steps.map((step) => ({
      statementId: step.statementId,
      also: [...(step.also ?? [])],
      drift: step.drift ? { key: step.drift.key, shown: step.drift.shown ?? null, gap: step.drift.gap ?? null } : null,
      tie: step.tie ? { resetId: step.tie.resetId, side: step.tie.side } : null,
      from: step.from,
      to: step.to,
      weight: step.weight,
      nodeId: step.nodeId,
      limit: step.limit,
      sentence: E.stepSentence(step, chain.side, name),
      running: E.limitSentence(step, chain.side, reference, name),
      notes: words.stepNotes(net, step, name),
    })),
  };
}

function explain(c: ResetCase, without: string | null, reference: string, event: string): Explained {
  const { network: net, solution } = solved(c, without);
  const found = E.windowWhy(net, solution, reference, event);
  const side = (end: 'earliest' | 'latest'): Side => {
    const { chain, open } = found[end];
    return {
      chain: chain ? chainOf(net, reference, chain) : null,
      open,
      openWords: open ? words.openSentences(end, open, name, reference) : null,
    };
  };
  return {
    status: found.status,
    ...found.bounds,
    earliest: side('earliest'),
    latest: side('latest'),
    conflicts: found.conflicts.map((conflict) => [...conflict.statementIds]),
    group: [...found.group],
    missing: words.missingSentences(found, name),
    clocks: found.clocks.map((use) => ({
      key: use.key,
      rate: use.rate,
      ahead: use.ahead,
      narrowedBy: use.narrowedBy.map((chain) => ({ side: chain.side, chain: chainOf(net, E.ORIGIN, chain) })),
      words: words.clockSentences(use, name),
    })),
    resets: found.resets.map((use) => ({
      resetId: use.resetId,
      event: use.event,
      time: { status: use.time.status, ...('bounds' in use.time ? use.time.bounds : { min: null, max: null }) },
      shownBefore: [...use.shownBefore],
      shownAfter: [...use.shownAfter],
      setAside: [...use.setAside],
      words: words.resetSentences(net, use, name),
    })),
    unused: found.unused.map(({ statementId, why }) => ({ statementId, why })),
  };
}

export const application: Explainer = {
  explain,
  changes(c, without, event) {
    const view = (left: string | null) => {
      const { network, solution } = solved(c, left);
      return { network, solution, why: E.windowWhy(network, solution, E.ORIGIN, event) };
    };
    const then = view(without);
    const tie = (t: { resetId: string; side: string }) => `${t.resetId} ${t.side}`;
    return why.sideChanges(view(null), then).map((change) => ({
      side: change.side,
      change: change.change,
      restored: change.restored,
      dropped: change.dropped,
      restoredTies: change.restoredTies.map(tie),
      droppedTies: change.droppedTies.map(tie),
      rerouted: change.rerouted,
      words: words.changeSentences(then.network, change, name),
    }));
  },
  reasons(c) {
    const { network, solution } = solved(c, null);
    const troubles = E.troubles(solution);
    return E.suspects(network, solution).flatMap(({ statementId, implications }) =>
      implications.flatMap((implication) => {
        const trouble = troubles[implication.trouble]!;
        return implication.grounds.map((ground) => ({
          statementId,
          ground,
          text: why.groundText(ground, trouble, troubles.length === 1),
          kind: trouble.kind,
        }));
      }),
    );
  },
  suspects(c) {
    const { network, solution } = solved(c, null);
    return E.suspects(network, solution).map((s) => s.statementId);
  },
};

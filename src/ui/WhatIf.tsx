import { useEffect, useMemo, useState } from 'react';
import {
  clockNode,
  describeRelation,
  epochOf,
  relationEvents,
  suspects,
  troubles,
  unplacedKey,
  type Network,
  type Statement,
  type Suspect,
  type Trouble,
} from '../engine';
import { compare, listed, type Comparison } from '../interaction/comparison';
import { groundText } from '../interaction/reasons';
import { namesIn } from '../interaction/wording';
import { getApp, useApp } from './appStore';
import { ComparisonView } from './ComparisonView';
import { focusSoon } from './focus';
import { Id, Said } from './Said';
import { closeDock, goToReset, goToStatement, reveal, suppose, useView } from './viewStore';

/** A contradiction named in a few words. */
function titleOf(network: Network, trouble: Trouble): string {
  const name = namesIn(network);
  if (trouble.kind === 'clock') return `The statements about ${name(clockNode(trouble.clash.epoch))} disagree`;
  if (trouble.kind === 'group') {
    const ids = network.statements.map((s) => s.id).filter((id) => trouble.conflict.statementIds.includes(id));
    return `${listed(ids)} cannot all be true`;
  }
  const resets = resetsIn(network, [trouble]).map((r) => `the reset of ${r.clock} at “${r.event}”`);
  return `Something said about ${resets.join(' and ')} does not fit`;
}

/** The resets that the contradictions involve, each once. */
function resetsIn(network: Network, found: readonly Trouble[]) {
  const name = namesIn(network);
  const parts = found.flatMap((t) => (t.kind === 'reset' ? t.found.parts : []));
  return [...new Map(parts.map((p) => [`${p.clockId} ${p.resetId}`, p])).values()].map(({ clockId, resetId }) => {
    const clock = network.clocks.find((c) => c.id === clockId)!;
    return { clockId, resetId, clock: clock.name, event: name(clock.resets!.find((r) => r.id === resetId)!.event) };
  });
}

/** Switches off the statement supposed wrong, as one step that undo can take back. */
export function applyWhatIf(id: string) {
  const before = getApp();
  before.setEnabled(id, false);
  // Refused, and the case left as it was, if another tab has saved since.
  const { network } = getApp();
  if (network.statements.find((s) => s.id === id)?.enabled !== false) return useView.setState({ refused: before.network });
  reveal({ dock: { kind: 'whatif', id: null }, applied: { id, network } }, '#what-if-applied');
}

export function WhatIf({ chosen, comparison }: { chosen: string | null; comparison: Comparison | null }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const undo = useApp((s) => s.undo);
  const applied = useView((v) => v.applied);
  const refused = useView((v) => v.refused === network);
  const list = useMemo(() => suspects(network, solution), [network, solution]);
  const found = useMemo(() => troubles(solution), [solution]);
  const note = applied?.network === network ? applied.id : null;
  const nothing = list.length === 0 && found.length === 0;
  const statement = (id: string) => network.statements.find((s) => s.id === id)!;
  const resets = resetsIn(network, found);

  return (
    <section aria-label="What if" className="what-if" id="what-if" tabIndex={-1}>
      {!chosen && (
        <div className="dock-head">
          <h2>What if one statement is wrong?</h2>
          <button type="button" onClick={() => closeDock('#contradictions')}>
            Close
          </button>
        </div>
      )}

      {note && (
        <div className="applied" id="what-if-applied" tabIndex={-1}>
          <p>
            <strong>{note} is switched off.</strong> It is kept under Statements, and switching it on there brings it back.
          </p>
          <p className="row">
            <button
              type="button"
              onClick={() => {
                undo();
                focusSoon('#what-if', '#contradictions', '#dock');
              }}
            >
              Undo
            </button>
            <button type="button" className="link" onClick={() => goToStatement(note, 'use')}>
              Go to {note}
            </button>
          </p>
        </div>
      )}

      {chosen && (
        <div role="region" aria-label={`What if ${chosen} were wrong`} className="stack">
          <h2 id="what-if-result" tabIndex={-1}>
            What would change without {chosen}
          </h2>
          <p>
            <span className="words">“{statement(chosen).description}”</span> is left out here only. Your case has not
            changed.
          </p>
          {refused && (
            <p className="error" role="alert">
              Not switched off: this case changed in another tab. Choose which version to keep first.
            </p>
          )}
          {comparison ? (
            <ComparisonView
              comparison={comparison}
              filed={list.find((s) => s.statementId === chosen)!.implications.some((i) => i.grounds.includes('filed'))}
              titleOf={(t) => titleOf(comparison.scenario.network, t)}
            />
          ) : (
            <p role="status">Working out the case without {chosen}…</p>
          )}
        </div>
      )}

      {nothing ? (
        <p>Nothing in the case contradicts now. That does not show that what is left is right.</p>
      ) : (
        <>
          {chosen ? (
            <h3 className="again">Try another</h3>
          ) : (
            <p>
              Choose a statement to see the case worked out without it, with everything else that is in question judged
              again. Nothing changes unless you switch a statement off.
            </p>
          )}
          <p className="hint">
            Listed in the order of your case. The order says nothing about which is more likely to be wrong, and no
            statement is shown to be wrong because the rest can be true without it.
          </p>
          {found.length > 1 && (
            <ol className="troubles" aria-label="The contradictions">
              {found.map((t, i) => (
                <li key={i}>
                  Contradiction {i + 1}: {titleOf(network, t)}
                </li>
              ))}
            </ol>
          )}
          {resets.length > 0 && (
            <div className="reset-check">
              <p>
                A reset may be what is wrong: when it was, its place among the others, or that it happened at all. It is
                not a statement, so it cannot be switched off. Check it where it can be changed or removed.
              </p>
              <p className="row">
                {resets.map((r) => (
                  <button key={`${r.clockId} ${r.resetId}`} type="button" onClick={() => goToReset(r.clockId, r.resetId)}>
                    Check the reset of {r.clock} at {r.event}
                  </button>
                ))}
              </p>
            </div>
          )}

          {list.length === 0 ? (
            <p>No one statement is named by this, so there is nothing to leave out.</p>
          ) : (
            <ul className="suspects" aria-label="Statements in question">
              {list.map((s) => (
                <SuspectItem
                  key={s.statementId}
                  suspect={s}
                  statement={statement(s.statementId)}
                  found={found}
                  chosen={chosen === s.statementId}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

interface ItemProps {
  suspect: Suspect;
  statement: Statement;
  found: Trouble[];
  chosen: boolean;
}

function SuspectItem({ suspect, statement, found, chosen }: ItemProps) {
  const network = useApp((s) => s.network);
  const name = namesIn(network);
  const { id, relation, description } = statement;
  const formal = describeRelation(relation, name);
  const events = relationEvents(relation).map(name);
  const clock = 'clock' in relation ? name(clockNode(epochOf(relation) ?? unplacedKey(relation.clock))) : null;
  const about = [events.length > 0 && `${events.length === 1 ? 'Event' : 'Events'}: ${events.join(', ')}`, clock && `Clock: ${clock}`];

  return (
    <li className={chosen ? 'chosen' : undefined}>
      <p>
        <Id id={id} look={chosen ? 'supposed' : 'clash'} /> <span className="words">“{description}”</span>
      </p>
      {formal !== description && (
        <p className="hint">
          <Said>{formal}</Said>
        </p>
      )}
      <p className="hint">{about.filter(Boolean).join(' · ')}</p>
      <ul className="flagged" aria-label={`Why ${id} is in question`}>
        {suspect.implications.map(({ trouble, grounds }) => (
          <li key={trouble}>
            {found.length > 1 ? `Contradiction ${trouble + 1}` : titleOf(network, found[trouble]!)}:{' '}
            {grounds.map((g) => groundText(g, found[trouble]!, found.length === 1)).join('; ')}.
          </li>
        ))}
        {suspect.implications.length === 0 && <li>Not in use on account of a contradiction.</li>}
      </ul>
      <button type="button" id={`preview-${id}`} aria-pressed={chosen} onClick={() => suppose(id)}>
        What if {id}?
      </button>
    </li>
  );
}

/**
 * The comparison for one statement, worked out after the page has had a chance to
 * say that it is working. Each is kept for as long as the case stays as it is.
 */
export function useComparison(statementId: string | null): Comparison | null {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const kept = useMemo(() => new Map<string, Comparison>(), [network, solution]);
  const [, setDone] = useState(0);
  const known = statementId === null ? undefined : kept.get(statementId);

  useEffect(() => {
    if (statementId === null || kept.has(statementId)) return;
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        kept.set(statementId, compare(network, solution, statementId));
        setDone((n) => n + 1);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [statementId, network, solution, kept]);

  return known ?? null;
}

import { useState } from 'react';
import { describeRelation, suspects } from '../engine';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import { editStatement, writeStatement } from './Composer';
import { clashing, idle, contradictions } from './contradictions';
import { focusSoon } from './focus';
import { Icon } from './Icon';
import { Id, Said } from './Said';
import { reveal, suppose, useView } from './viewStore';

export interface Roles {
  earliest: Set<string>;
  latest: Set<string>;
}

type Filter = 'all' | 'clash' | 'idle';

export function StatementList({ roles, left }: { roles: Roles; left: string | null }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const setEnabled = useApp((s) => s.setEnabled);
  const remove = useApp((s) => s.removeStatement);
  const [chosen, setChosen] = useState<Filter>('all');
  const { statements, events, clocks } = network;
  const clash = clashing(solution);
  const why = idle(solution);
  const name = namesIn(network);
  const doubted = new Set(suspects(network, solution).map((s) => s.statementId));
  const used = statements.filter((s) => roles.earliest.has(s.id) || roles.latest.has(s.id)).length;
  const unused = (s: (typeof statements)[number]) => !s.enabled || why.has(s.id);

  const counts: Record<Filter, number> = {
    all: statements.length,
    clash: statements.filter((s) => clash.has(s.id)).length,
    idle: statements.filter(unused).length,
  };
  const filter = counts[chosen] > 0 ? chosen : 'all';
  const shown = statements.filter((s) => filter === 'all' || (filter === 'clash' ? clash.has(s.id) : unused(s)));

  const discard = (id: string) => {
    const at = shown.findIndex((s) => s.id === id);
    const neighbour = shown[at + 1] ?? shown[at - 1];
    remove(id);
    focusSoon(...(neighbour ? [`#edit-${neighbour.id}`] : []), '#write');
  };

  return (
    <section aria-label="Statements">
      <div className="panel-head">
        <button type="button" id="write" className="primary" onClick={() => writeStatement()}>
          <Icon name="add" /> Add a statement
        </button>
        {used > 0 && <span className="used-here">{used} used here</span>}
      </div>
      {(counts.clash > 0 || counts.idle > 0) && (
        <div className="filters" role="group" aria-label="Show">
          {(
            [
              ['all', 'All'],
              ['clash', counts.clash > 0 && contradictions(solution) > 1 ? 'In contradictions' : 'In the contradiction'],
              ['idle', 'Not in use'],
            ] as const
          ).map(
            ([key, label]) =>
              counts[key] > 0 && (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setChosen(key)}>
                  {label} {counts[key]}
                </button>
              ),
          )}
        </div>
      )}
      <div className="scroller" tabIndex={-1}>
        {statements.length === 0 && (
          <div className="nothing">
            {events.length + clocks.length < 2 ? (
              <>
                <p>Name another thing that happened, or say when this one was.</p>
                <button type="button" onClick={() => reveal({ tab: 'events' }, '#new-event')}>
                  Add an event
                </button>
              </>
            ) : (
              <p>Now say what you know about them. Until then, each could have happened at any time.</p>
            )}
          </div>
        )}
        <ul className="list statements">
          {shown.map((s) => {
            const formal = describeRelation(s.relation, name);
            const own = s.description !== '' && s.description !== formal && s.description !== formal.slice(0, 300);
            const cited = roles.earliest.has(s.id) || roles.latest.has(s.id);
            const look = s.id === left ? 'supposed' : clash.has(s.id) ? 'clash' : cited ? 'used' : '';
            const meaning = `${formal}${s.relation.kind === 'before' || s.relation.kind === 'after' ? ' · at least 1 min apart' : ''}${s.origin === 'drag' ? ' · added by dragging' : ''}`;
            return (
              <li key={s.id} id={`statement-${s.id}`} className={`${look} ${s.enabled ? '' : 'off'}`}>
                <Id id={s.id} look={look} />
                <div id={`said-${s.id}`}>
                  {own && <p className="words">{s.description}</p>}
                  <p className={own ? 'meaning' : 'plain'}>
                    <Said>{meaning}</Said>
                  </p>
                  {!s.enabled && <p className="state">Switched off</p>}
                  {s.enabled && why.has(s.id) && <p className="state">Not in use: {why.get(s.id)}</p>}
                  {s.id === left && <p className="state">Left out while you suppose</p>}
                  {clash.has(s.id) && <span className="sr-only">In a contradiction. </span>}
                  {roles.earliest.has(s.id) && <span className="sr-only">Sets the earliest time. </span>}
                  {roles.latest.has(s.id) && <span className="sr-only">Sets the latest time. </span>}
                  {doubted.has(s.id) && s.id !== left && (
                    <button type="button" className="link" onClick={() => suppose(s.id)}>
                      What if {s.id} is wrong?
                    </button>
                  )}
                </div>
                <div className="side">
                  <label className="switch" title={s.enabled ? 'Switch off' : 'Switch on'}>
                    <input
                      type="checkbox"
                      role="switch"
                      id={`use-${s.id}`}
                      aria-label={`Use statement ${s.id}`}
                      aria-describedby={`said-${s.id}`}
                      checked={s.enabled}
                      onChange={(e) => {
                        setEnabled(s.id, e.target.checked);
                        useView.setState({ touched: s.id });
                      }}
                    />
                    <span />
                  </label>
                  <div className="actions">
                    <button type="button" id={`edit-${s.id}`} className="icon quiet" aria-label={`Edit statement ${s.id}`} title="Edit" onClick={() => editStatement(s)}>
                      <Icon name="edit" />
                    </button>
                    <button type="button" className="icon quiet" aria-label={`Delete statement ${s.id}`} title="Delete" onClick={() => discard(s.id)}>
                      <Icon name="bin" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

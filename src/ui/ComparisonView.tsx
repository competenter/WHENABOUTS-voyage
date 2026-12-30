import { Fragment, useState } from 'react';
import { ORIGIN, troubles, type Bounds, type Scenario, type Trouble } from '../engine';
import { compareBounds, listed, type Change, type Comparison, type EventChange, type GapChange } from '../interaction/comparison';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import { ClockAssumption, ConflictDetails } from './Conflict';
import { Explanation, WhyButton } from './Explanation';
import { editStatement } from './Composer';
import { gapText, timeText } from './format';
import { Bar } from './marks';
import { Said } from './Said';
import type { Scale } from './axis';
import { useView, whyKey } from './viewStore';

const LABELS: Record<Change, string> = {
  lost: 'Has no time now',
  widened: 'Widened: less precise',
  moved: 'Moved',
  restored: 'Gets a time',
  narrowed: 'Narrowed',
  none: 'Still no clock time',
  same: 'Unchanged',
};

/** The same, after a number. */
const COUNTED: Record<Change, string> = {
  lost: 'with no time now',
  widened: 'widened: less precise',
  moved: 'moved',
  restored: 'given a time',
  narrowed: 'narrowed',
  none: 'still with no clock time',
  same: 'unchanged',
};

/** What became less precise comes first, so that a long table cannot hide it. */
const ORDER: Change[] = ['lost', 'widened', 'moved', 'restored', 'narrowed', 'none', 'same'];
const ROWS = 20;
const GAPS = 5;

interface Props {
  comparison: Comparison;
  /** Whether the statement is under suspicion for being on the wrong side of a reset. */
  filed: boolean;
  titleOf: (trouble: Trouble) => string;
}

export function ComparisonView({ comparison, filed, titleOf }: Props) {
  const { scenario, resolves, events, errors, gapsGained, gapsLessPrecise, back, still, added, warnings } = comparison;
  const { statementId: id, network, solution } = scenario;
  const [all, setAll] = useState(false);
  const statement = useApp((s) => s.network.statements.find((x) => x.id === id)!);
  const name = namesIn(network);
  const sorted = [...events].sort((a, b) => ORDER.indexOf(a.change) - ORDER.indexOf(b.change));
  const changed = sorted.filter((e) => e.change !== 'same');
  const open = useView((v) => v.why);
  // An event being looked into stays in the table, whatever this what-if does to it.
  const top = changed.slice(0, ROWS);
  const rows = all ? sorted : sorted.filter((e) => top.includes(e) || open.has(whyKey(ORIGIN, e.eventId)));
  const counts = ORDER.filter((c) => c !== 'same')
    .map((c) => [c, events.filter((e) => e.change === c).length] as const)
    .filter(([, n]) => n > 0);
  const unchanged = events.length - changed.length;
  const remaining = resolves ? [] : troubles(solution);
  const unanchored = events.filter((e) => e.then.status === 'unanchored').map((e) => name(e.eventId));

  return (
    <>
      <p className={resolves ? 'outcome' : 'outcome remains'} data-testid="outcome">
        {resolves ? (
          <>
            <strong>Without {id}, no contradiction is left.</strong> That does not show that {id} is wrong: leaving out a
            different statement may do the same. The times below rest on the statements that are left. If one of those is
            wrong, they can rule out the true time.
          </>
        ) : (
          <>
            <strong>A contradiction remains without {id}.</strong> There may be another mistake, or this may not be one.
            Nothing further has been left out to force an answer, and times shown here may still rest on a mistake.
          </>
        )}
      </p>
      <p data-testid="counts">
        {events.length === 0
          ? 'There are no events.'
          : [...counts.map(([c, n]) => `${n} ${COUNTED[c]}`), ...(unchanged > 0 ? [`${unchanged} unchanged`] : [])].join(' · ')}
      </p>
      {gapsGained.length > 0 && events.every((e) => e.change === 'none') && (
        <p>No event has a clock time either way. What this changes is in the gaps between events, listed below.</p>
      )}

      {rows.length > 0 && (
        <div className="scroll">
          <table className="events" role="table">
            <caption className="sr-only">Possible true time of each event, as the case is and without {id}</caption>
            <thead>
              <tr role="row">
                <th role="columnheader">Event</th>
                <th role="columnheader">Your case now</th>
                <th role="columnheader" className="hyp">What-if: without {id}</th>
                <th role="columnheader">Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <Fragment key={e.eventId}>
                  <Row event={e} name={name(e.eventId)} />
                  {open.has(whyKey(ORIGIN, e.eventId)) && (
                    <tr role="row" className="why-row">
                      <td role="cell" colSpan={4}>
                        <Explanation scenario={scenario} reference={ORIGIN} event={e.eventId} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!all && sorted.length > rows.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Show all {sorted.length} events
        </button>
      )}

      {errors.length > 0 && (
        <div className="scroll">
          <table role="table">
            <caption>Clock errors that would differ</caption>
            <thead>
              <tr role="row">
                <th role="columnheader">Clock</th>
                <th role="columnheader">Your case now</th>
                <th role="columnheader" className="hyp">What-if: without {id}</th>
              </tr>
            </thead>
            <tbody>
              {errors.map((e) => (
                <tr role="row" key={e.key}>
                  <th role="rowheader" scope="row">{e.name}</th>
                  <td role="cell" data-label="Your case now">{e.now}</td>
                  <td role="cell" data-label="What-if" className="hyp">{e.then}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Gaps title="Gaps between events that would become less precise" gaps={gapsLessPrecise} name={name} scenario={scenario} />
      <Gaps title="Gaps between events that would be gained or narrowed" gaps={gapsGained} name={name} scenario={scenario} />

      {unanchored.length > 0 && (
        <p data-testid="unanchored">
          Still tied to no clock time: {listed(unanchored.slice(0, 12))}
          {unanchored.length > 12 && ` and ${unanchored.length - 12} more`}.
        </p>
      )}

      <div data-testid="use">
        {back.length > 0 && <p>Not in use now, but back in use here: {listed(back)}.</p>}
        {still.length > 0 && <p>Still not in use here: {listed(still)}.</p>}
        {added.length > 0 && <p>In use now, but not here: {listed(added)}.</p>}
      </div>

      <div className="warnings">
        <Warnings title="Contradictions now" lines={warnings.now} />
        <Warnings title={`Without ${id}`} lines={warnings.then} hyp />
      </div>

      {remaining.length > 0 && (
        <details className="remaining" open={remaining.length === 1}>
          <summary>Why it still cannot all be true</summary>
          {remaining.map((t, i) => (
            <div key={i}>
              <p>
                <strong>{titleOf(t)}</strong>
              </p>
              {conflictsOf(t).map((conflict) => (
                <ConflictDetails key={conflict.statementIds.join()} conflict={conflict} nodes={solution.graph.nodes} network={network} />
              ))}
              {t.kind === 'group' && <ClockAssumption conflict={t.conflict} network={network} />}
            </div>
          ))}
        </details>
      )}

      <div className="apply">
        <p className="hint">
          Switching {id} off keeps it in the case, not in use, until you switch it on again or undo. The case is then worked
          out as shown here{resolves ? '' : ', with the contradiction that is left'}.
        </p>
        {filed && (
          <p className="hint">
            If it is only filed on the wrong side of a reset, you can move it instead and keep what it says.
          </p>
        )}
        <p>
          <button type="button" className="link" onClick={() => editStatement(statement)}>
            Edit {id} instead
          </button>
        </p>
      </div>
    </>
  );
}

const conflictsOf = (t: Trouble) => (t.kind === 'clock' ? t.clash.conflicts : [t.kind === 'reset' ? t.found.conflict : t.conflict]);

function Row({ event, name }: { event: EventChange; name: string }) {
  const { now, then, change } = event;
  return (
    <tr role="row" className={`change-${change}`}>
      <th role="rowheader" scope="row">
        {name} <WhyButton reference={ORIGIN} event={event.eventId} label={name} />
      </th>
      <td role="cell" data-label="Your case now">
        <Said>{timeText(now)}</Said>
      </td>
      <td role="cell" data-label="What-if" className="hyp">
        <Said>{timeText(then)}</Said>
        {now.status === 'absolute' && then.status === 'absolute' && compareBounds(now.bounds, then.bounds) !== 'same' && (
          <Bars now={now.bounds} then={then.bounds} />
        )}
      </td>
      <td role="cell" className="what">{LABELS[change]}</td>
    </tr>
  );
}

/** The two ranges on one scale of their own. A side with no limit runs to the edge. */
function Bars({ now, then }: { now: Bounds; then: Bounds }) {
  const known = [now.min, now.max, then.min, then.max].filter((n) => n !== null);
  const [low, high] = [Math.min(...known), Math.max(...known)];
  const room = Math.max(1, (high - low) / 10);
  const domain: [number, number] = [low - room, high + room];
  const small = { domain, x: (t: number) => 3 + ((t - domain[0]) / (domain[1] - domain[0])) * 154 } as Scale;
  return (
    <svg className="bars" width="160" height="28" aria-hidden="true">
      <Bar bounds={now} scale={small} y={7} height={6} />
      <Bar bounds={then} scale={small} y={21} height={6} className="supposed" />
    </svg>
  );
}

interface GapsProps {
  title: string;
  gaps: GapChange[];
  name: (id: string) => string;
  scenario: Scenario;
}

function Gaps({ title, gaps, name, scenario }: GapsProps) {
  const open = useView((v) => v.why);
  if (gaps.length === 0) return null;
  return (
    <div className="gaps">
      <p>
        {title} ({gaps.length}):
      </p>
      <ul>
        {gaps.slice(0, GAPS).map((g) => (
          <li key={`${g.from} ${g.to}`}>
            {name(g.to)} after {name(g.from)}: {gapText(g.now)} now, <span className="hyp">{gapText(g.then)}</span> in the
            what-if <WhyButton reference={g.from} event={g.to} label={`${name(g.to)} after ${name(g.from)}`} />
            {open.has(whyKey(g.from, g.to)) && <Explanation scenario={scenario} reference={g.from} event={g.to} />}
          </li>
        ))}
      </ul>
      {gaps.length > GAPS && <p className="hint">And {gaps.length - GAPS} more.</p>}
    </div>
  );
}

function Warnings({ title, lines, hyp }: { title: string; lines: string[]; hyp?: boolean }) {
  return (
    <div className={hyp ? 'hyp' : undefined}>
      <p>
        <strong>{title}</strong>
      </p>
      <ul>
        {lines.length === 0 ? <li>None.</li> : lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </div>
  );
}

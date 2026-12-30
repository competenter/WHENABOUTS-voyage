import { useMemo } from 'react';
import {
  absoluteWindow,
  boundChain,
  clockNode,
  describeAhead,
  describePrecision,
  describeRate,
  describeRelation,
  epochsOf,
  flip,
  formatTime,
  ORIGIN,
  stepSentence,
  type Clock,
  type ClockId,
  type Side,
  type Solution,
} from '../engine';
import { about, clashOf, correctionWindow, dependsOn, eventsRead, statedError } from '../interaction/clockView';
import { howOften, partView } from '../interaction/resetView';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import type { Frame, Scale } from './axis';
import { ClockHistory } from './ClockHistory';
import { writeStatement } from './Composer';
import { DriftForm } from './DriftForm';
import { offsetBounds, timeText } from './format';
import { openReset, ResetClock } from './ResetClock';
import { Rulers } from './Rulers';
import { Id, Said } from './Said';
import { closeDock, goToContradiction, goToStatement } from './viewStore';

/** Whether any contradiction involves this clock or something it read. */
function inContradiction(solution: Solution, clockId: ClockId): boolean {
  return (
    Boolean(clashOf(solution, clockId)) ||
    solution.graph.breaks.some((b) => b.parts.some((p) => p.clockId === clockId)) ||
    solution.components.some((c) => !c.consistent && c.clockIds.some((key) => key === clockId || key.startsWith(`${clockId}@`)))
  );
}

export function ClockDock({ clock, frame, axis }: { clock: Clock; frame: Frame; axis: Scale | null }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const name = namesIn(network);
  const clash = clashOf(solution, clock.id);
  const window = correctionWindow(solution, clock.id);
  const statements = about(network, clock.id);
  const readings = statements.filter((s) => s.relation.kind === 'reading');
  const parts = useMemo(() => epochsOf(clock).map((epoch) => partView(network, solution, epoch)), [network, solution, clock]);
  const known = window.status === 'absolute' ? flip(window.bounds) : null;

  const title = clock.resets
    ? `${clock.name} was reset ${howOften(clock.resets.length)}`
    : clash
      ? `The statements about ${clock.name} disagree`
      : clock.drift
        ? `${clock.name} drifts ${describeRate(clock.drift)}`
        : known
          ? `${clock.name} is ${describeAhead(known)}`
          : window.status === 'conflicted'
            ? `${clock.name} is in a contradiction`
            : `Nothing says how wrong ${clock.name} was`;

  return (
    <section className="clock-dock" role="group" aria-label={`About ${clock.name}`}>
      <div className="dock-head">
        <h2>{title}</h2>
        <p className="row">
          {!clock.resets && (
            <button type="button" id={`add-reset-${clock.id}`} onClick={() => openReset(clock.id)}>
              It was reset or put right
            </button>
          )}
          <button type="button" onClick={() => closeDock(`#open-clock-${clock.id}`)}>
            Close
          </button>
        </p>
      </div>
      {clash && !clock.resets && (
        <p className="warning">They cannot all be true, so none of them is in use, and nothing is worked out from this clock.</p>
      )}
      {inContradiction(solution, clock.id) && (
        <p>
          <button type="button" className="link" onClick={() => goToContradiction()}>
            See the contradiction it is in
          </button>
        </p>
      )}

      {axis && !clash && (
        <>
          <p className="hint">
            Its own scale is laid under the true time, moved over by its error.
            {known && known.min !== known.max && ' Each mark is smeared across every minute it may have stood for.'}
          </p>
          <Rulers clock={clock} network={network} solution={solution} parts={parts} frame={frame} axis={axis} />
        </>
      )}

      {clock.resets ? (
        <ResetClock clock={clock} />
      ) : (
        <>
          {!clock.drift && !clash && <Constant clock={clock} />}
          {!clash && clock.drift && <ClockHistory clock={clock} />}
        </>
      )}

      {readings.length > 0 && !clock.resets && (clash || !clock.drift) && (
        <div>
          <h3>Read off it</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>It showed</th>
                  <th>Possible true time</th>
                </tr>
              </thead>
              <tbody>
                {readings.map((s) => {
                  if (s.relation.kind !== 'reading') return null;
                  const { event, shown, early, late } = s.relation;
                  return (
                    <tr key={s.id}>
                      <th scope="row">
                        <Id id={s.id} /> {name(event)}
                      </th>
                      <td>
                        <Said>{`${formatTime(shown)}${describePrecision(early, late)}${s.enabled ? '' : ' · switched off'}`}</Said>
                      </td>
                      <td>
                        <Said>{timeText(absoluteWindow(solution, event))}</Said>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!clock.resets && (
        <div>
          <h3>Did its error change?</h3>
          <p className="hint">
            {clock.drift
              ? `This assumes its error changes by ${describeRate(clock.drift)} of true time, and never jumps. A reset that is not described shows only if statements clash.`
              : 'This assumes one constant error. If it drifted, or was reset or put right, say so: otherwise that shows only if statements clash.'}
          </p>
          <DriftForm clock={clock} />
        </div>
      )}

      <div>
        <h3>What rests on it</h3>
        {clash && !clock.resets ? <Nothing clock={clock} /> : <Depends clock={clock} />}
      </div>

      <div>
        <h3>Statements about it</h3>
        {statements.length === 0 ? (
          <p className="hint">Nothing is said about this clock yet.</p>
        ) : (
          <ul className="about-list">
            {statements.map((s) => (
              <li key={s.id}>
                <Id id={s.id} />
                <span className="grow">
                  <Said>{describeRelation(s.relation, name)}</Said>
                  {!s.enabled && ' · switched off'}
                </span>
                <button type="button" className="link" onClick={() => goToStatement(s.id)}>
                  Go to {s.id}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="row">
          <button type="button" onClick={() => writeStatement({ kind: 'reading', clockId: clock.id })}>
            Say what it showed
          </button>
          <button type="button" onClick={() => writeStatement({ kind: 'offset', clockId: clock.id })}>
            Say how wrong it was
          </button>
        </p>
      </div>
      <p className="hint">Possible times are worked out from your statements. They are not checked facts.</p>
    </section>
  );
}

/** The one error of a clock taken to be wrong by the same amount throughout, and why it is that. */
function Constant({ clock }: { clock: Clock }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const name = namesIn(network);
  const window = correctionWindow(solution, clock.id);
  const stated = statedError(network, clock.id);

  const chain = (side: Side) => {
    // The latest correction is the least the clock can be ahead, and the other way round.
    const found = boundChain(solution, ORIGIN, clockNode(clock.id), side);
    if (!found) return null;
    const title = side === 'latest' ? 'Least fast' : 'Most fast';
    return (
      <div role="group" aria-label={`${title} it can be`}>
        <h4>{title} it can be, because:</h4>
        <ol className="loop">
          {found.steps.map((step) => {
            const s = network.statements.find((item) => item.id === step.statementId)!;
            return (
              <li key={step.statementId}>
                <Id id={step.statementId} /> {s.description ? `“${s.description}”` : describeRelation(s.relation, name)}
                <small>
                  so: <Said>{stepSentence(step, side, name)}</Said>
                </small>
              </li>
            );
          })}
        </ol>
      </div>
    );
  };

  return (
    <>
      <dl className="facts">
        <dt>Stated error</dt>
        <dd data-testid="stated">
          {stated ? (
            <>
              {describeAhead(stated.ahead)} <span className="hint">({stated.ids.join(', ')})</span>
            </>
          ) : (
            'nothing stated'
          )}
        </dd>
        <dt>Possible error, using every statement</dt>
        <dd data-testid="possible">
          {window.status === 'absolute'
            ? describeAhead(flip(window.bounds))
            : window.status === 'unanchored'
              ? 'not known'
              : 'no answer: its group has a contradiction'}
        </dd>
        <dt>Correction to add to its readings</dt>
        <dd data-testid="correction">{window.status === 'absolute' ? offsetBounds(window.bounds) : 'not known'}</dd>
      </dl>
      {window.status === 'absolute' && (
        <details>
          <summary>Why its error is that</summary>
          <div className="sums-of">
            {chain('latest')}
            {chain('earliest')}
          </div>
        </details>
      )}
    </>
  );
}

/** Which answers would be different without this clock. */
function Depends({ clock }: { clock: Clock }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const name = namesIn(network);
  const depends = useMemo(() => dependsOn(network, solution, clock.id), [network, solution, clock.id]);
  return (
    <div data-testid="depends">
      <p>
        {depends.times.length > 0
          ? `Possible times that rest on this clock: ${depends.times.map(name).join(', ')}.`
          : 'No possible time rests on this clock.'}
      </p>
      {depends.gaps.length > 0 && <p>Gaps that rest on it: between {depends.gaps.map(name).join(', ')}.</p>}
    </div>
  );
}

function Nothing({ clock }: { clock: Clock }) {
  const network = useApp((s) => s.network);
  const read = eventsRead(network, clock.id).map(namesIn(network));
  return <p data-testid="depends">{read.length > 0 ? `Get nothing from this clock: ${read.join(', ')}.` : 'Nothing rests on this clock.'}</p>;
}

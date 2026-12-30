import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isClockNode, ORIGIN, statementsOf, troubles, type Solution } from '../engine';
import type { Comparison } from '../interaction/comparison';
import { pinStatement } from '../interaction/drag';
import { reaches, routeOf, twoRoutes } from '../interaction/routes';
import { disputes, figures } from '../interaction/timelineModel';
import { useApp } from './appStore';
import { frameFor, scale } from './axis';
import { ConflictDetails } from './Conflict';
import { DockPane } from './DockPane';
import type { Explained } from './explained';
import { focusSoon } from './focus';
import { clockBounds, offsetBounds } from './format';
import { Graph, type Joined } from './Graph';
import { ClocksSetAside, DisputeFigure } from './ReadingMarks';
import { Id, Said, useOneDay } from './Said';
import { TimesTable } from './TimesTable';
import { useDrag } from './useDrag';
import { closeDock, openDock, useView, type Dock } from './viewStore';
import { applyWhatIf } from './WhatIf';

interface Props {
  dock: Dock | null;
  explained: Explained | null;
  /** The case without the statement supposed wrong, once worked out. */
  comparison: Comparison | null;
}

/** The two routes of the contradiction being looked at, where it has them. */
const routesOf = (solution: Solution, dock: Dock | null) => {
  if (dock?.kind !== 'conflict') return null;
  const trouble = troubles(solution)[dock.index];
  return trouble?.kind === 'group' ? twoRoutes(trouble.conflict, solution.graph.nodes) : null;
};

export function Stage({ dock, explained, comparison }: Props) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const undo = useApp((s) => s.undo);
  const canUndo = useApp((s) => s.history.past.length > 0);
  const show = useView((v) => v.show);
  const references = useView((v) => v.references);
  const [width, setWidth] = useState(1000);
  const view = useRef<HTMLDivElement>(null);
  const frame = frameFor(width, useOneDay());

  useLayoutEffect(() => {
    const element = view.current!;
    const measure = () => element.clientWidth > 0 && setWidth(Math.max(280, element.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const clash = useMemo(() => routesOf(solution, dock), [solution, dock]);
  const why = useMemo(() => {
    if (!explained) return [];
    const { earliest, latest, referenceId } = explained;
    return [earliest, latest].flatMap((c) => (c ? [routeOf(c, referenceId)] : []));
  }, [explained]);

  const drawn = useMemo(() => {
    const steps = clash?.axis === 'time' ? reaches([clash.earliest, clash.latest]) : explained?.referenceId === ORIGIN ? reaches(why) : [];
    return figures(network, solution, references, comparison?.scenario ?? null, steps);
  }, [network, solution, references, comparison, clash, why, explained]);
  const disputed = useMemo(() => disputes(network, solution), [network, solution]);
  const explains = useMemo(
    () => new Set([...(explained?.earliest?.steps ?? []), ...(explained?.latest?.steps ?? [])].flatMap(statementsOf)),
    [explained],
  );
  const { dragging, message, commit, cancel, handlers } = useDrag(solution, references, frame);

  const subject = explained?.eventId ?? (clash && !isClockNode(clash.meetId) ? clash.meetId : null);
  const figure =
    clash?.axis === 'time' || (dock?.kind === 'clock' && drawn.figures[0]?.mode.kind === 'absolute')
      ? drawn.figures.find((f) => f.mode.kind === 'absolute')
      : drawn.figures.find((f) => f.rows.some((r) => r.id === subject));
  const last = drawn.figures.length + drawn.rest.length + disputed.length === 1;
  const joined: Joined | null =
    dragging || frame.narrow || show === 'table' || !figure || !subject || !last
      ? null
      : clash?.axis === 'time'
        ? { eventId: clash.meetId, guides: [{ at: clash.latest.end.at, side: 'clash' }, { at: clash.earliest.end.at, side: 'earliest' }], short: [clash.latest.end.at, clash.earliest.end.at] }
        : { eventId: subject, guides: why.map((r) => ({ at: r.end.at, side: r.side })) };

  // Bring the row being explained into the part of the graph on screen.
  useEffect(() => {
    const row = subject && document.getElementById(`row-${subject}`);
    const box = view.current!;
    if (!row || box.scrollHeight <= box.clientHeight) return;
    const [top, bottom] = [row.offsetTop - 40, row.offsetTop + row.offsetHeight];
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  }, [subject]);

  const supposed = dock?.kind === 'whatif' ? dock.id : null;
  const nothing = drawn.figures.length === 0;

  return (
    <div className="stage">
      {supposed && (
        <div className="supposing">
          <Id id={supposed} look="supposed" />
          <p className="grow">
            <strong>Supposing {supposed} is wrong</strong> Nothing in your case has changed.
          </p>
          <button type="button" className="suppose" onClick={() => applyWhatIf(supposed)}>
            Switch off {supposed}
          </button>
          <button type="button" onClick={() => closeDock(`#preview-${supposed}`)}>
            Stop supposing
          </button>
        </div>
      )}
      <section aria-label="Timeline" className="timeline" id="timeline" tabIndex={-1}>
        <div className="stage-head">
          <h2>Timeline</h2>
          <div className="segment" role="group" aria-label="Show as">
            {(['graph', 'table'] as const).map((as) => (
              <button key={as} type="button" aria-pressed={show === as} onClick={() => useView.setState({ show: as })}>
                {as === 'graph' ? 'Graph' : 'Table'}
              </button>
            ))}
          </div>
          <button type="button" className="link" onClick={() => openDock({ kind: 'help', page: 'graph' }, '#help-page')}>
            How to read this
          </button>
        </div>
        <div className="graph" ref={view}>
          {show === 'table' ? (
            <TimesTable />
          ) : (
            <>
              <Graph
                network={network}
                solution={solution}
                figures={drawn.figures}
                rest={drawn.rest}
                frame={frame}
                selected={subject}
                joined={joined}
                explains={explains}
                dragging={dragging}
                handlers={handlers}
              />
              {disputed.map((d) => (
                <DisputeFigure key={d.key} dispute={d} network={network} frame={frame} />
              ))}
              <ClocksSetAside network={network} solution={solution} />
              {nothing && !solution.consistent && (
                <div className="graph-note">
                  <p>No times can be worked out while these statements contradict each other.</p>
                  <p className="hint">Suppose one of them is wrong, edit it, or undo the last change.</p>
                  {canUndo && (
                    <button
                      type="button"
                      onClick={() => {
                        undo();
                        focusSoon('#timeline');
                      }}
                    >
                      Undo last change
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>
      {message && (
        <p className="error stage-error" role="alert">
          {message}
        </p>
      )}
      {dragging && (
        <div className={`dock dragbar ${dragging.preview.valid ? '' : 'impossible'}`} role="status">
          <h2>
            <Said>{pinStatement(network, dragging.session, dragging.value).description.replace('Set by dragging: ', 'Trying ')}</Said>
          </h2>
          {dragging.preview.valid ? (
            <p>
              Keeping this time adds it as a new assumption. Your statements are not changed.
              {dragging.session.replaced.length > 0 &&
                ` It replaces your earlier drag assumption ${dragging.session.replaced.map((s) => s.id).join(', ')}.`}
            </p>
          ) : (
            <>
              <p>
                Not possible. Allowed:{' '}
                <Said>{(dragging.session.mode.kind === 'absolute' ? clockBounds : offsetBounds)(dragging.session.allowed)}</Said>.
              </p>
              <ConflictDetails conflict={dragging.preview.conflict} nodes={dragging.session.solution.graph.nodes} network={dragging.preview.network} />
            </>
          )}
          <p className="row">
            <button type="button" className="primary" onClick={commit} disabled={!dragging.preview.valid}>
              Keep this time
            </button>
            <button type="button" onClick={cancel}>
              Cancel
            </button>
          </p>
        </div>
      )}
      <div className="dock" id="dock" tabIndex={-1} hidden={dragging !== null}>
        <DockPane
          dock={dock}
          explained={explained}
          comparison={comparison}
          frame={frame}
          axis={figure ? scale(frame, figure) : null}
          joined={joined !== null}
        />
      </div>
    </div>
  );
}

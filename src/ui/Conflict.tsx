import { Fragment } from 'react';
import {
  clockNode,
  describeAhead,
  describeRate,
  explainConflict,
  troubles,
  type ClockClash,
  type Conflict,
  type Network,
  type ResetBreak,
  type ResetPart,
  type Trouble,
} from '../engine';
import { listed } from '../interaction/comparison';
import { limitText, twoRoutes } from '../interaction/routes';
import { domainAround } from '../interaction/timelineModel';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import { scale, type Frame, type Scale } from './axis';
import { driftOf, useIntroducedBy } from './contradictions';
import { focusSoon } from './focus';
import { Axis } from './marks';
import { RouteSteps, Shortfall } from './Routes';
import { Id, Said } from './Said';
import { explore, openDock, suppose } from './viewStore';

const NUMBERS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

function describePart(network: Network, { clockId, resetId, side }: ResetPart, name: (id: string) => string): string {
  const clock = network.clocks.find((c) => c.id === clockId)!;
  const event = name(clock.resets!.find((r) => r.id === resetId)!.event);
  return side === 'order'
    ? `The reset of ${clock.name} at “${event}” came after the one before it.`
    : `What is filed as ${side} the reset of ${clock.name} at “${event}” happened ${side} it.`;
}

/** The working: each statement, what it allows, and why together they cannot hold. */
export function ConflictDetails({ conflict, nodes, network }: { conflict: Conflict; nodes: string[]; network: Network }) {
  const { steps, summary } = explainConflict(conflict, nodes, network);
  return (
    <div className="working">
      <ol className="loop">
        {steps.map((step, i) => (
          <li key={i}>
            {step.statementId ? (
              <>
                <Id id={step.statementId} look="clash" /> “{step.description}”
              </>
            ) : (
              step.description
            )}
            {step.also?.map((id) => (
              <Fragment key={id}>
                {' '}
                with <Id id={id} look="clash" /> “{network.statements.find((s) => s.id === id)!.description}”
              </Fragment>
            ))}
            <small>
              so: <Said>{step.bound}</Said>
            </small>
          </li>
        ))}
      </ol>
      <p>
        <Said>{summary}</Said>
      </p>
    </div>
  );
}

export function ClockAssumption({ conflict, network }: { conflict: Conflict; network: Network }) {
  const clocks = network.clocks.filter((c) => conflict.clockIds.includes(c.id)).map((c) => c.name);
  if (clocks.length === 0) return null;
  return (
    <p>
      This also assumes that {listed(clocks)} did not drift or get reset beyond what is said under Clocks. If that is
      wrong, these statements may all be true.
    </p>
  );
}

interface DrawingProps {
  conflict: Conflict;
  nodes: string[];
  network: Network;
  frame: Frame;
  /** The axis of the graph above, for a contradiction about times on it. */
  axis: Scale | null;
  joined: boolean;
}

/** The two sides as routes that ought to meet, or the working alone where that would not say it all. */
export function ConflictDrawing({ conflict, nodes, network, frame, axis, joined }: DrawingProps) {
  const both = twoRoutes(conflict, nodes);
  const name = namesIn(network);
  if (!both) return <ConflictDetails conflict={conflict} nodes={nodes} network={network} />;

  const { earliest, latest, startId, meetId, short, axis: kind } = both;
  const error = kind === 'error';
  const ends = [earliest, latest].flatMap((r) => r.hops.flatMap((h) => [h.to.at, h.from?.at ?? h.to.at]));
  const own =
    kind === 'time' && axis
      ? null
      : scale(frame, { mode: kind === 'time' ? { kind: 'absolute' } : { kind: 'relative', referenceId: startId }, domain: domainAround(error ? [0, ...ends.map((n) => 0 - n)] : ends) });
  const across = own ?? axis!;
  const x = (at: number) => across.x(error ? 0 - at : at);
  const side = (route: typeof earliest) => limitText(meetId, route.side, route.end.at, name, startId);
  const ruler = own && error ? { ...own, tick: (n: number) => (n === 0 ? 'right' : describeAhead({ min: n, max: n }).replace('exactly ', '')), target: Math.min(own.target, 6) } : own;

  return (
    <div className="two-sides">
      <p>
        <Said>{`One side puts ${side(earliest)}. The other puts ${side(latest)}.`}</Said>
      </p>
      {ruler && <Axis frame={frame} scale={ruler} />}
      <RouteSteps route={earliest} network={network} name={name} frame={frame} x={x} joined={joined && !own} look="clash" />
      <RouteSteps route={latest} network={network} name={name} frame={frame} x={x} joined={joined && !own} look="clash" />
      <Shortfall from={x(latest.end.at)} to={x(earliest.end.at)} by={short} frame={frame} />
      <details>
        <summary>Show the sums</summary>
        <ConflictDetails conflict={conflict} nodes={nodes} network={network} />
      </details>
    </div>
  );
}

export function Contradictions({ index, frame, axis, joined }: { index: number; frame: Frame; axis: Scale | null; joined: boolean }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const setEnabled = useApp((s) => s.setEnabled);
  const undo = useApp((s) => s.undo);
  const introducedBy = useIntroducedBy();
  const found = troubles(solution);
  const trouble = found[index];
  if (!trouble) return null;
  const { ids, title } = summaryOf(network, trouble);
  const { nodes } = solution.graph;
  const drawing = { nodes, network, frame, axis, joined };

  return (
    <section aria-label="Contradictions" id="contradictions" tabIndex={-1}>
      <div className="dock-head">
        <h2>{title}</h2>
        {found.length > 1 && (
          <p className="row">
            <span className="hint">
              {index + 1} of {found.length} separate contradictions
            </span>
            <button type="button" onClick={() => openDock({ kind: 'conflict', index: (index + 1) % found.length }, '#contradictions')}>
              Next
            </button>
          </p>
        )}
      </div>
      {introducedBy && (
        <p className="row">
          <span>Your last change ({introducedBy}) introduced this.</span>
          <button
            type="button"
            onClick={() => {
              undo();
              focusSoon('#undo', '#redo');
            }}
          >
            Undo this change
          </button>
        </p>
      )}

      {trouble.kind === 'clock' && <ClockTrouble clash={trouble.clash} {...drawing} />}
      {trouble.kind === 'reset' && <ResetTrouble found={trouble.found} {...drawing} />}
      {trouble.kind === 'group' && <ConflictDrawing conflict={trouble.conflict} {...drawing} />}

      <div className="act">
        <h3>Suppose one of them is wrong</h3>
        <p className="row">
          {ids.map((id) => (
            <button key={id} type="button" id={`preview-${id}`} onClick={() => suppose(id)}>
              What if {id}?
            </button>
          ))}
          <button type="button" className="link" onClick={explore}>
            See what is in question, and why
          </button>
        </p>
        <details>
          <summary>Switch one off without looking first</summary>
          <p className="row">
            {ids.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setEnabled(id, false);
                  focusSoon('#contradictions', '#dock');
                }}
              >
                Switch off {id}
              </button>
            ))}
          </p>
        </details>
      </div>
      <div className="caveats">
        <p>Nothing here says which one is wrong.</p>
        {trouble.kind === 'group' && <ClockAssumption conflict={trouble.conflict} network={network} />}
        <p>
          This is not necessarily the smallest set that clashes, and more contradictions may appear once it is settled.
          Times still shown for other events rest on the statements in use, and can rule out the true time if one of those
          is wrong.
        </p>
      </div>
    </section>
  );
}

function summaryOf(network: Network, trouble: Trouble): { ids: string[]; title: string } {
  if (trouble.kind === 'clock') {
    return { ids: trouble.clash.contested, title: `The statements about ${namesIn(network)(clockNode(trouble.clash.epoch))} disagree` };
  }
  if (trouble.kind === 'reset') return { ids: trouble.found.conflict.statementIds, title: 'Something said about a reset does not fit' };
  const ids = network.statements.map((s) => s.id).filter((id) => trouble.conflict.statementIds.includes(id));
  if (ids.length === 1) return { ids, title: `${ids[0]} cannot be true by itself` };
  return { ids, title: ids.length === 2 ? 'These two can’t both be true' : `These ${NUMBERS[ids.length]?.toLowerCase() ?? ids.length} can’t all be true` };
}

type Drawing = Omit<DrawingProps, 'conflict'>;

function ClockTrouble({ clash, ...drawing }: Drawing & { clash: ClockClash }) {
  const { network } = drawing;
  const name = namesIn(network);
  const clockName = name(clockNode(clash.epoch));
  const clock = network.clocks.find((c) => c.id === clash.clockId)!;
  const drift = driftOf(network, clash.epoch);
  const read = new Set(
    network.statements.flatMap((s) => (s.relation.kind === 'reading' && clash.unused.includes(s.id) ? [s.relation.event] : [])),
  );
  const events = network.events.filter((e) => read.has(e.id)).map((e) => e.name);
  const whole = !clock.resets?.length;
  return (
    <div className="trouble" role="group" aria-label={`The statements about ${clockName} disagree`}>
      <p>
        They cannot all be true, so none of them is in use.
        {events.length > 0 && ` Nothing shown for ${events.join(', ')} comes from ${clockName}.`}
        {!whole && ` What is said of the other parts of ${clock.name}’s history is still in use.`}
      </p>
      {clash.conflicts.map((conflict) => (
        <ConflictDrawing key={conflict.statementIds.join()} conflict={conflict} {...drawing} />
      ))}
      <p>
        {drift
          ? `This assumes ${clockName} drifts ${describeRate(drift)}. If it may drift faster, change that under Clocks.`
          : 'If it drifted, say by how much under Clocks.'}{' '}
        It may also have been reset{whole ? '' : ' again'}, or a reading may be on the wrong side of a reset. A reset is
        only ever added by you, under Clocks.{' '}
        <button type="button" className="link" onClick={() => openDock({ kind: 'clock', id: clock.id })}>
          Look at {clock.name}
        </button>
      </p>
    </div>
  );
}

function ResetTrouble({ found, ...drawing }: Drawing & { found: ResetBreak }) {
  const { network } = drawing;
  const name = namesIn(network);
  const unused = found.statementIds;
  return (
    <div className="trouble" role="group" aria-label="A reset does not fit">
      <p>These cannot all be true, taken with the order a reset puts things in:</p>
      <ul className="bullets">
        {found.parts.map((part) => {
          const text = describePart(network, part, name);
          return <li key={text}>{text}</li>;
        })}
      </ul>
      <ConflictDetails conflict={found.conflict} nodes={drawing.nodes} network={network} />
      <p>
        It is not known what is wrong. A reading may be on the wrong side, the time or order of a reset may be mistaken, or
        the mistake may be in another clock’s reading or the time of an event. So the statements found as possible causes
        are not in use, some of which may well be right. If more than one thing is wrong, what is still shown may rest on a
        mistake.
        {unused.length > 0 && ` Not in use: ${unused.join(', ')}.`}
      </p>
    </div>
  );
}

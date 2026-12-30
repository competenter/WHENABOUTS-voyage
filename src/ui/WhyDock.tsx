import { useMemo, useState } from 'react';
import {
  absoluteWindow,
  allEpochs,
  boundsWithoutEach,
  clockNode,
  describePrecision,
  describeRate,
  epochOf,
  formatOffset,
  formatTime,
  isClockNode,
  limitSentence,
  ORIGIN,
  readingRanges,
  relativeWindow,
  statementsOf,
  stepSentence,
  unplacedKey,
  type BoundChain,
  type Bounds,
  type Side,
} from '../engine';
import { setAside } from '../interaction/clockView';
import { routeOf } from '../interaction/routes';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import { scale, type Frame, type Scale } from './axis';
import type { Explained } from './explained';
import { focusSoon } from './focus';
import { clockBounds, offsetBounds } from './format';
import { RouteSteps } from './Routes';
import { Id, Said } from './Said';
import { goToContradiction, useView } from './viewStore';
import { writeStatement } from './Composer';

/** What clocks showed for this event, kept apart from anything worked out. */
function Readings({ eventId, referenceId = ORIGIN }: { eventId: string; referenceId?: string }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const name = namesIn(network);
  const ranges = useMemo(() => readingRanges(network, solution, referenceId), [network, solution, referenceId]);
  const says = (id: string) => {
    const range = ranges.find((r) => r.statementId === id);
    if (!range?.bounds) return null;
    const text = (referenceId === ORIGIN ? clockBounds : offsetBounds)(range.bounds);
    const from = referenceId === ORIGIN ? '' : `, measured from ${name(referenceId)}`;
    return range.basis === 'own' ? `by that clock alone: ${text}${from}` : `with its error worked out from other statements: ${text}${from}`;
  };
  const readings = network.statements.flatMap((s) =>
    s.relation.kind === 'reading' && s.relation.event === eventId ? [{ ...s.relation, id: s.id, enabled: s.enabled }] : [],
  );
  if (readings.length === 0) return null;
  const ignored = setAside(network, solution, eventId);

  return (
    <div className="observed" role="group" aria-label="Clock readings">
      <h3>What clocks showed</h3>
      <ul>
        {readings.map((r) => (
          <li key={r.id}>
            <Id id={r.id} />{' '}
            <Said>{`${name(clockNode(epochOf(r) ?? unplacedKey(r.clock)))} showed ${formatTime(r.shown)}${describePrecision(r.early, r.late)}${r.enabled ? '' : ' · switched off'}`}</Said>
            {says(r.id) && (
              <small>
                <Said>{says(r.id)!}</Said>
              </small>
            )}
          </li>
        ))}
      </ul>
      {ignored.map((clock) => (
        <p key={clock.name} className="warning">
          The statements about {clock.name} disagree, so what it showed is not in use here.
        </p>
      ))}
    </div>
  );
}

/** In a case with clocks, what the last change did to this event's times, if anything. */
function Changed({ eventId, referenceId, now }: { eventId: string; referenceId: string; now: Bounds }) {
  const hasClocks = useApp((s) => s.network.clocks.length > 0);
  const before = useApp((s) => s.before);
  const lastChange = useApp((s) => s.lastChange);
  const known = before?.graph.index;
  if (!hasClocks || !lastChange || !known?.has(eventId) || !known.has(referenceId)) return null;

  const clock = referenceId === ORIGIN;
  const window = clock ? absoluteWindow(before!, eventId) : relativeWindow(before!, referenceId, eventId);
  const what = { change: 'the last change', undo: 'undoing', redo: 'redoing' }[lastChange.kind];
  const lead = `Before ${what} (${lastChange.label})`;
  if (window.status === 'conflicted') return <p data-testid="changed">{lead} no time fitted, because of a contradiction.</p>;
  if (!('bounds' in window)) return <p data-testid="changed">{lead} nothing limited it.</p>;
  if (window.bounds.min === now.min && window.bounds.max === now.max) return null;
  return (
    <p data-testid="changed">
      <Said>{`${lead} it was ${(clock ? clockBounds : offsetBounds)(window.bounds)}.`}</Said>
    </p>
  );
}

interface Props {
  explained: Explained;
  frame: Frame;
  axis: Scale | null;
  joined: boolean;
}

export function WhyDock({ explained, frame, axis, joined }: Props) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const [side, setSide] = useState<Side>('earliest');
  const sums = useView((v) => v.why.has('sums'));
  const { eventId, referenceId, group } = explained;
  const name = namesIn(network);
  const event = name(eventId);
  const absolute = absoluteWindow(solution, eventId);
  const frameOf = (title: string, body: React.ReactNode) => (
    <section aria-label="Why these times" className="why-dock">
      <h2>{title}</h2>
      {body}
    </section>
  );

  if (absolute.status === 'conflicted') {
    return frameOf(
      `No time fits ${event}`,
      <>
        <p>
          The statements about it, or about events linked with it, contradict each other.{' '}
          <button type="button" className="link" onClick={() => goToContradiction()}>
            See the contradiction
          </button>
        </p>
        <Readings eventId={eventId} />
      </>,
    );
  }
  if (!group) {
    const own = solution.components[solution.componentOf[solution.graph.index.get(eventId)!]!]!;
    const read = own.clockIds.map((id) => name(clockNode(id)));
    return frameOf(
      `${event} has no possible times yet`,
      <>
        <p>
          {read.length > 0
            ? `Only the time on ${read.join(' and ')} is known for ${event}, not how far that is from the true time.`
            : `No statement in use links ${event} to another event or to a clock time, so it could be at any time.`}
        </p>
        <p>
          <button type="button" onClick={() => writeStatement({ a: '', b: eventId })}>
            Say something about it
          </button>
        </p>
        <Readings eventId={eventId} />
      </>,
    );
  }
  const steps = [...(explained.earliest?.steps ?? []), ...(explained.latest?.steps ?? [])];
  const assumed = [...new Set(steps.flatMap((step) => [step.from, step.to]).filter(isClockNode))].map(name);
  const drifting = allEpochs(network.clocks).filter((e) => e.drift && steps.some((step) => step.drift?.key === e.key));

  const clock = referenceId === ORIGIN;
  const relative = clock ? null : relativeWindow(solution, referenceId, eventId);
  const bounds: Bounds =
    absolute.status === 'absolute' ? absolute.bounds : relative?.status === 'related' ? relative.bounds : { min: null, max: null };

  if (referenceId === eventId) {
    return frameOf(
      `${event} is the starting point`,
      <>
        <p>Other events in its group are measured from it. Measure from a different event, above, to see its limits.</p>
        <Readings eventId={eventId} />
      </>,
    );
  }

  const across = axis ?? scale(frame, { mode: clock ? { kind: 'absolute' } : { kind: 'relative', referenceId }, domain: [0, 60] });
  const range = (clock ? clockBounds : offsetBounds)(bounds);
  const route = (which: Side) => {
    const chain = explained[which];
    const title = chain
      ? `Not ${which === 'earliest' ? 'before' : 'after'} ${(clock ? formatTime : formatOffset)(chain.value)}`
      : which === 'earliest'
        ? 'No earliest time'
        : 'No latest time';
    return (
      <div key={which} className={`one-side ${side === which ? '' : 'other'}`} data-side={which}>
        <h3>
          <Said>{title}</Said>
        </h3>
        {chain ? (
          <RouteSteps route={routeOf(chain, referenceId)} network={network} name={name} frame={frame} x={across.x} joined={joined} />
        ) : (
          <p className="hint">Nothing says how {which === 'earliest' ? 'early' : 'late'} it could be.</p>
        )}
      </div>
    );
  };

  return (
    <section aria-label="Why these times" className="why-dock">
      <div className="dock-head">
        <h2>
          Why {event} is{' '}
          <span data-testid="verdict">
            <Said>{range}</Said>
          </span>
        </h2>
        <button
          type="button"
          aria-expanded={sums}
          onClick={() => {
            const why = new Set(useView.getState().why);
            if (sums) why.delete('sums');
            else why.add('sums');
            useView.setState({ why });
          }}
        >
          {sums ? 'Hide the sums' : 'Show the sums'}
        </button>
      </div>
      {!clock && <p className="hint">No clock time is known here, so this is measured from {name(referenceId)}.</p>}
      <Changed eventId={eventId} referenceId={referenceId} now={bounds} />
      {frame.narrow && (
        <div className="segment" role="group" aria-label="Which limit">
          {(['earliest', 'latest'] as const).map((which) => (
            <button key={which} type="button" aria-pressed={side === which} onClick={() => setSide(which)}>
              {which === 'earliest' ? 'Earliest' : 'Latest'}
            </button>
          ))}
        </div>
      )}
      {route('earliest')}
      {route('latest')}
      {assumed.length > 0 && (
        <p className="hint">
          Assumes {assumed.join(' and ')} {assumed.length === 1 ? 'was' : 'were each'} wrong by the same amount throughout.
        </p>
      )}
      {drifting.map((c) => (
        <p className="hint" key={c.key}>
          Assumes the error of {name(clockNode(c.key))} changed by {describeRate(c.drift!)}, and never jumped.
        </p>
      ))}
      {sums && (
        <div className="sums-of">
          <Limit side="earliest" chain={explained.earliest} explained={explained} />
          <Limit side="latest" chain={explained.latest} explained={explained} />
        </div>
      )}
      <Readings eventId={eventId} referenceId={referenceId} />
    </section>
  );
}

function Limit({ side, chain, explained }: { side: Side; chain: BoundChain | null; explained: Explained }) {
  const network = useApp((s) => s.network);
  const setEnabled = useApp((s) => s.setEnabled);
  const { eventId, referenceId } = explained;
  const clock = referenceId === ORIGIN;
  const format = clock ? formatTime : formatOffset;
  const name = namesIn(network);
  const title = side === 'earliest' ? 'Earliest' : 'Latest';

  const without = useMemo(() => {
    const ids = [...new Set(chain?.steps.flatMap(statementsOf))];
    const each = ids.length > 0 ? boundsWithoutEach(network, referenceId, eventId, ids) : [];
    return new Map(ids.map((id, i) => [id, each[i]!]));
  }, [network, chain, referenceId, eventId]);

  if (!chain) {
    return (
      <div className="limit" role="group" aria-label={`${title} limit`}>
        <h3>{title}: no limit</h3>
        <p className="hint">No chain of statements sets {side === 'earliest' ? 'an' : 'a'} {side} time.</p>
      </div>
    );
  }

  const consequence = (id: string) => {
    const rest = without.get(id)!;
    if (rest.status === 'disconnected') return clock ? 'this event would have no clock time.' : 'nothing would link these two events.';
    const value = side === 'earliest' ? rest.bounds.min : rest.bounds.max;
    if (value === null) return `there would be no ${side} limit.`;
    return value === chain.value
      ? 'nothing changes here, because another chain gives the same limit.'
      : `the ${side} would be ${format(value)}.`;
  };

  return (
    <div className={`limit ${side}`} role="group" aria-label={`${title} limit`}>
      <h3>
        {title}: <Said>{format(chain.value)}</Said>
      </h3>
      <p className="hint">
        {without.size === 1 ? 'Because of this statement.' : `Because these ${without.size} statements chain together.`}
      </p>
      <ol>
        {chain.steps.map((step, i) => {
          const sentence = stepSentence(step, side, name);
          const running = limitSentence(step, side, referenceId, name);
          const ids = statementsOf(step);
          const drifting = allEpochs(network.clocks).find((e) => e.key === step.drift?.key);

          return (
            <li key={i}>
              {ids.map((id) => (
                <p key={id}>
                  <Id id={id} /> “{network.statements.find((s) => s.id === id)!.description}”
                </p>
              ))}
              <p>
                <Said>{`${drifting?.drift ? `Together, with ${name(clockNode(drifting.key))} drifting ${describeRate(drifting.drift)}: ` : ''}${sentence}${running && running !== sentence ? `, so ${running}` : ''}.`}</Said>
              </p>
              {ids.map((id) => (
                <p className="hint" key={id}>
                  <Said>{`Without ${ids.length === 1 ? 'it' : id}, ${consequence(id)}`}</Said>{' '}
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setEnabled(id, false);
                      focusSoon('#dock');
                    }}
                  >
                    Switch off {id}
                  </button>
                </p>
              ))}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

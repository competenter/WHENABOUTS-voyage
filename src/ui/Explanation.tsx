import {
  clockNode,
  describeRelation,
  formatDuration,
  formatTime,
  isClockNode,
  keptWhy,
  limitSentence,
  ORIGIN,
  statementsOf,
  stepSentence,
  type BoundStep,
  type Network,
  type Scenario,
  type Side,
  type Solution,
  type StatementId,
  type WindowWhy,
} from '../engine';
import {
  changeSentences,
  clockSentences,
  missingSentences,
  openSentences,
  resetSentences,
  standingText,
  stepNotes,
  unusedText,
  type From,
} from '../interaction/explanation';
import { cited, sideChanges, standing, type Case } from '../interaction/reasons';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import { ConflictDetails } from './Conflict';
import { clockBounds, offsetBounds } from './format';
import { Id, Said } from './Said';
import { setWhy, useView, whyKey } from './viewStore';

const windowText = (why: WindowWhy) => {
  if (why.status === 'bounded') return why.referenceId === ORIGIN ? clockBounds(why.bounds) : offsetBounds(why.bounds);
  if (why.status === 'unanchored') return 'no known clock time';
  return why.status === 'unlinked' ? 'not connected' : 'no time fits';
};

/** The button that opens an explanation, and closes it again. */
export function WhyButton({ reference, event, label }: { reference: string; event: string; label: string }) {
  const key = whyKey(reference, event);
  const open = useView((v) => v.why.has(key));
  return (
    <button type="button" className="why-toggle" id={`toggle-${key}`} aria-expanded={open} aria-controls={open ? key : undefined} onClick={() => setWhy(key, !open)}>
      Why?<span className="sr-only"> {label}</span>
    </button>
  );
}

interface Props {
  scenario: Scenario;
  reference: string;
  event: string;
}

export function Explanation({ scenario, reference, event }: Props) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const key = whyKey(reference, event);
  const id = scenario.statementId;
  const solved = (n: Network, s: Solution): Case => ({ network: n, solution: s, why: keptWhy(n, s, reference, event) });
  const now = solved(network, solution);
  const then = solved(scenario.network, scenario.solution);
  const name = namesIn(network);
  const title = reference === ORIGIN ? name(event) : `${name(event)} after ${name(reference)}`;
  const changes = sideChanges(now, then);
  const close = () => {
    setWhy(key, false);
    document.getElementById(`toggle-${key}`)?.focus();
  };

  return (
    <div
      className="explanation"
      id={key}
      role="group"
      aria-label={`Why: ${title}`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        close();
      }}
    >
      <div className="dock-head">
        <h3>Why: {title}</h3>
        <button type="button" onClick={close}>
          Close explanation
        </button>
      </div>
      <ul className="differs" aria-label={`What differs without ${id}`}>
        {changes.map((change) => (
          <li key={change.side}>{changeSentences(then.network, change, namesIn(then.network)).join(' ')}</li>
        ))}
      </ul>
      <div className="columns">
        <Column from="now" title="Your case now" own={now} other={then} leftOut={id} />
        <Column from="then" title={`What-if: without ${id}`} own={then} other={now} leftOut={id} />
      </div>
    </div>
  );
}

interface ColumnProps {
  from: From;
  title: string;
  own: Case;
  other: Case;
  leftOut: StatementId;
}

function Column({ from, title, own, other, leftOut }: ColumnProps) {
  const { network, solution, why } = own;
  const name = namesIn(network);
  const key = `${whyKey(why.referenceId, why.eventId)} ${from}`;

  const statement = (id: StatementId) => network.statements.find((s) => s.id === id)!;
  const wording = (id: StatementId) => {
    const s = statement(id);
    return (
      <>
        <Id id={id} /> {s.description ? `“${s.description}”` : describeRelation(s.relation, name)}
      </>
    );
  };
  const tag = (id: StatementId) => {
    const where = standing(id, other, leftOut);
    return <span className={`tag tag-${where}`}>{standingText(where, from)}</span>;
  };

  const step = (s: BoundStep, side: Side, i: number) => {
    const running = limitSentence(s, side, why.referenceId, name);
    return (
      <li key={i}>
        {statementsOf(s).map((id) => (
          <p key={id}>
            {wording(id)} {tag(id)}
          </p>
        ))}
        {!s.statementId && <p>The order of two resets</p>}
        <p className="so">
          so: <Said>{stepSentence(s, side, name)}</Said>
        </p>
        {stepNotes(network, s, name).map((note) => (
          <p key={note} className="note">
            <Said>{note}</Said>
          </p>
        ))}
        {running && i > 0 && (
          <p className="running">
            Together: <Said>{running}</Said>
          </p>
        )}
      </li>
    );
  };

  const limit = (side: Side) => {
    const { chain, open } = why[side];
    const value = why.bounds[side === 'earliest' ? 'min' : 'max'];
    const question = value === null ? `Why is there no ${side} time?` : `Why is this the ${side} possible time?`;
    return (
      <Disclosure id={`${key} ${side}`} summary={question}>
        {chain ? (
          <>
            <p>
              {cited(chain).length === 1 ? 'Because of this statement.' : `Because these ${cited(chain).length} statements chain together.`}
            </p>
            <ol className="chain">{chain.steps.map((s, i) => step(s, side, i))}</ol>
          </>
        ) : (
          openSentences(side, open!, name, why.referenceId).map((line) => (
            <p key={line}>
              <Said>{line}</Said>
            </p>
          ))
        )}
      </Disclosure>
    );
  };

  const chains = [why.earliest.chain, why.latest.chain].filter((c) => c !== null);

  return (
    <section className={from === 'then' ? 'column hyp' : 'column'} aria-label={title}>
      <p className="column-title">{title}</p>
      <p className="column-window">
        <Said>{windowText(why)}</Said>
      </p>
      {from === 'then' && (
        <p>
          <span className="tag tag-excluded">Left out</span> {wording(leftOut)}
        </p>
      )}
      {missingSentences(why, name).map((line) => (
        <p key={line}>
          <Said>{line}</Said>
        </p>
      ))}
      {why.conflicts.map((conflict) => (
        <ConflictDetails key={conflict.statementIds.join()} conflict={conflict} nodes={solution.graph.nodes} network={network} />
      ))}
      {why.status === 'bounded' && (
        <>
          {limit('earliest')}
          {limit('latest')}
        </>
      )}
      {why.clocks.length > 0 && (
        <Disclosure id={`${key} clocks`} summary={`Clock assumptions (${why.clocks.length})`}>
          {why.clocks.map((use) => (
            <div key={use.key} className="assumption">
              <p>
                <strong>{name(clockNode(use.key))}</strong>
              </p>
              {clockSentences(use, name).map((line) => (
                <p key={line}>
                  <Said>{line}</Said>
                </p>
              ))}
              {use.narrowedBy.length > 0 && (
                <ul>
                  {[...new Set(use.narrowedBy.flatMap(cited))].map((id) => (
                    <li key={id}>
                      {wording(id)} {tag(id)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </Disclosure>
      )}
      {why.resets.length > 0 && (
        <Disclosure id={`${key} resets`} summary={`Resets (${why.resets.length})`}>
          {why.resets.map((reset) => (
            <div key={reset.resetId} className="assumption">
              {resetSentences(network, reset, name).map((line) => (
                <p key={line}>
                  <Said>{line}</Said>
                </p>
              ))}
            </div>
          ))}
        </Disclosure>
      )}
      {why.unused.length > 0 && (
        <Disclosure id={`${key} unused`} summary={`Not in use here (${why.unused.length})`}>
          <ul className="unused">
            {why.unused.map(({ statementId, why: reason }) => (
              <li key={statementId}>
                {wording(statementId)}{' '}
                <span className={statementId === leftOut && from === 'then' ? 'tag tag-excluded' : 'tag tag-aside'}>
                  {unusedText(reason, statementId === leftOut && from === 'then')}
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
      {chains.length > 0 && (
        <Disclosure id={`${key} sums`} summary="The sums">
          <p className="hint">
            In minutes from the start of Day 1. t is a true time; c is what to add to a clock’s reading to get one.
          </p>
          {chains.map((chain) => (
            <div key={chain.side}>
              <p>{chain.side === 'earliest' ? 'Earliest' : 'Latest'}:</p>
              <ul className="sums">
                {chain.steps.map((s, i) => (
                  <li key={i}>
                    <code>{inequality(s, name)}</code>
                  </li>
                ))}
              </ul>
              <p>
                Adding them up gives <code>{why.referenceId === ORIGIN ? formatTime(chain.value) : formatDuration(chain.value)}</code>.
              </p>
            </div>
          ))}
        </Disclosure>
      )}
    </section>
  );
}

function inequality({ from, to, weight }: BoundStep, name: (node: string) => string): string {
  const term = (node: string) => `${isClockNode(node) ? 'c' : 't'}(${name(node)})`;
  if (from === ORIGIN) return `${term(to)} ≤ ${weight}`;
  if (to === ORIGIN) return `${term(from)} ≥ ${0 - weight}`;
  return `${term(to)} − ${term(from)} ≤ ${weight}`;
}

function Disclosure({ id, summary, children }: { id: string; summary: string; children: React.ReactNode }) {
  const open = useView((v) => v.why.has(id));
  return (
    <details open={open} onToggle={(e) => setWhy(id, e.currentTarget.open)}>
      <summary>{summary}</summary>
      {open && children}
    </details>
  );
}

import { useState } from 'react';
import { serialise } from '../persistence/schema';
import { NEW_CASE, openedSample, resetLabel } from '../samples/scenarios';
import { useApp } from './appStore';
import { contradictions, useClockNews, useIntroducedBy } from './contradictions';
import { ask } from './Dialog';
import { downloadCase } from './download';
import { isEmpty, replaceCase } from './files';
import { focusSoon } from './focus';
import { HelpMenu } from './Help';
import { Icon, Mark } from './Icon';
import { Menu } from './Menu';
import { OpenFile } from './OpenFile';
import { useEffects } from './Receipt';
import { SAMPLES, shortTitle } from './samples';
import { goToContradiction } from './viewStore';

const PAST_TENSE = { change: 'Done', undo: 'Undone', redo: 'Redone' };

export function TopBar({ practice, headline }: { practice: boolean; headline: boolean }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const undo = useApp((s) => s.undo);
  const redo = useApp((s) => s.redo);
  const undoLabel = useApp((s) => s.history.past.at(-1)?.label);
  const redoLabel = useApp((s) => s.history.future.at(-1)?.label);
  const lastChange = useApp((s) => s.lastChange);
  const introducedBy = useIntroducedBy();
  const clockNews = useClockNews();
  const effects = useEffects();
  const count = contradictions(solution);
  const Title = headline ? 'p' : 'h1';

  return (
    <header className="top">
      <Title className="wordmark">
        <Mark />
        <span>Whenabouts</span>
      </Title>
      <span className="divide" />
      {practice ? <p className="fits">Practice case. Your own case is untouched</p> : <CaseMenu />}
      {!practice && isEmpty(network) ? null : count === 0 ? (
        <span className="fits status">
          <Icon name="fits" /> <span>Everything fits</span>
        </span>
      ) : (
        <button type="button" className="wrong status" onClick={() => goToContradiction()}>
          <Icon name="clash" /> {count} <span>{count === 1 ? 'contradiction' : 'contradictions'}</span>
        </button>
      )}
      <p className="changes" aria-live="polite">
        {lastChange && `${PAST_TENSE[lastChange.kind]}: ${lastChange.label}.`}
        {introducedBy && <strong> This created a contradiction.</strong>}
        {clockNews && <strong className={solution.consistent ? 'settled' : undefined}> {clockNews}</strong>}
        <span className="sr-only"> {effects.length > 2 ? `The possible times of ${effects.length} events changed.` : effects.join(' ')}</span>
      </p>
      <div className="history">
        <button
          type="button"
          id="undo"
          className="quiet"
          onClick={() => {
            undo();
            focusSoon('#undo', '#redo');
          }}
          disabled={!undoLabel}
          title={undoLabel && `Undo: ${undoLabel}`}
        >
          <Icon name="undo" /> <span>Undo</span>
        </button>
        <button
          type="button"
          id="redo"
          className="quiet"
          onClick={() => {
            redo();
            focusSoon('#redo', '#undo');
          }}
          disabled={!redoLabel}
          title={redoLabel && `Redo: ${redoLabel}`}
        >
          <Icon name="redo" /> <span>Redo</span>
        </button>
      </div>
      <HelpMenu practice={practice} />
    </header>
  );
}

function CaseMenu() {
  const [open, setOpen] = useState(false);
  const network = useApp((s) => s.network);
  const past = useApp((s) => s.history.past);
  const replace = useApp((s) => s.replaceNetwork);
  const empty = isEmpty(network);
  const sample = openedSample(past);
  const changed = sample && serialise(sample.network) !== serialise(network) ? sample : null;
  const title = empty ? 'New case' : sample ? shortTitle(sample) : 'Your case';

  return (
    <Menu
      id="case"
      className="quiet case"
      open={open}
      onOpen={setOpen}
      label={
        <>
          <span>{title}</span> <Icon name="down" />
        </>
      }
    >
      <button
        type="button"
        disabled={empty}
        onClick={() => replaceCase({ events: [], clocks: [], statements: [] }, NEW_CASE, 'Start a new case?', 'Start a new case')}
      >
        New case
      </button>
      <OpenFile className="button" onDone={() => setOpen(false)} />
      <button type="button" disabled={empty} onClick={() => downloadCase(network)}>
        Save to a file
      </button>
      {changed && (
        <button
          type="button"
          onClick={() =>
            ask({
              title: 'Reset this sample?',
              text: 'It goes back to how it was when you opened it. Undo brings your changes back.',
              yes: 'Discard my changes',
              onYes: () => replace(changed.network, resetLabel(changed)) && focusSoon('#undo'),
            })
          }
        >
          Reset this sample
        </button>
      )}
      <p>Files are JSON. Cases are kept in this browser and go nowhere else.</p>
      <hr />
      <p>Samples</p>
      {SAMPLES.map((s) => (
        <button key={s.id} type="button" onClick={s.open}>
          <span className="both">
            <strong>{s.title}</strong>
            <small>{s.about}</small>
          </span>
        </button>
      ))}
    </Menu>
  );
}

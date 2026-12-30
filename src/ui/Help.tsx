import { useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { Sample, SAMPLES_OF } from './marks';
import { Menu } from './Menu';
import { setPrefs, usePrefs, type Theme } from './prefs';
import { leaveTutorial, startTutorial } from './tutorialSteps';
import { closeDock, openDock, type HelpPage } from './viewStore';

const TITLES: Record<HelpPage, string> = {
  graph: 'How to read the graph',
  keys: 'Keyboard shortcuts',
  limits: 'What this can’t tell you',
};

const THEMES: [Theme, string][] = [
  ['system', 'Same as this device'],
  ['light', 'Light'],
  ['dark', 'Dark'],
];

export const showHelp = (page: HelpPage) => openDock({ kind: 'help', page }, '#help-page');

export function HelpMenu({ practice }: { practice: boolean }) {
  const [open, setOpen] = useState(false);
  const theme = usePrefs((p) => p.theme);
  return (
    <Menu
      id="help"
      right
      open={open}
      onOpen={setOpen}
      label={
        <>
          <Icon name="help" /> <span>Help</span>
        </>
      }
    >
      {practice ? (
        <button type="button" onClick={() => leaveTutorial()}>
          Leave the tutorial
        </button>
      ) : (
        <button type="button" onClick={() => startTutorial('#help')}>
          Tutorial
        </button>
      )}
      {(Object.keys(TITLES) as HelpPage[]).map((page) => (
        <button key={page} type="button" onClick={() => showHelp(page)}>
          {TITLES[page]}
        </button>
      ))}
      <hr />
      <fieldset>
        <legend>Colours</legend>
        {THEMES.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="theme" checked={theme === value} onChange={() => setPrefs({ theme: value })} /> {label}
          </label>
        ))}
      </fieldset>
    </Menu>
  );
}

const MARKS: [keyof typeof SAMPLES_OF, string, string][] = [
  ['possible', 'Possible times', 'Every minute between the light post and the dark post fits. The middle is no likelier than the ends.'],
  ['open', 'No limit on one side', 'Nothing in use says how early, or how late, it could be.'],
  ['exact', 'One time', 'Only this minute fits.'],
  ['grip', 'A grip', 'Drag it to try a time, or use the arrow keys. It is a handle, not an estimate.'],
  ['reading', 'What a clock says', 'The true times one clock allows for by itself, given how far out it may be.'],
  ['linked', 'Round ends', 'The clock’s error was worked out from other statements, so this is not separate evidence.'],
  ['unknown', 'Hatching', 'Nothing is concluded here. The reason is written beside it.'],
  ['step', 'A step', 'How far one statement moves you, from one event to the next. The minutes are above it.'],
  ['short', 'A red bracket', 'The gap that no time can bridge, where two sides disagree.'],
  ['supposed', 'Gold and dashed', 'Only supposed. It is so in a what-if, or while you drag, and not in your case.'],
  ['smear', 'A smeared mark', 'The mark on a clock could have stood for any of these minutes.'],
  ['reset', 'A double line', 'A clock was reset here, and its error starts again.'],
];

const KEYS: [string, string][] = [
  ['Ctrl or Cmd + Z', 'Undo'],
  ['Ctrl or Cmd + Shift + Z, or Y', 'Redo'],
  ['Left and right arrows, on a grip', 'Try a time one minute earlier or later'],
  ['Shift + arrows, on a grip', 'Ten minutes at a time'],
  ['Enter, on a grip', 'Keep the time being tried'],
  ['Escape', 'Let go of a time, or close a menu, form or what-if'],
  ['Left and right arrows, on the tabs', 'Move between Statements, Events and Clocks'],
];

const LIMITS = [
  'Possible times hold the true time only if every statement in use is true, and so is what is assumed of each clock. One mistake is enough to rule the true time out.',
  'If nothing contradicts a mistaken statement, there is no warning.',
  'A timeline where everything fits is not proof that it happened that way.',
  'Settling a contradiction does not show which statement was wrong. Often, leaving out any of several would settle it.',
  'A clock is taken to be wrong by the same amount throughout, unless you say it drifts or was reset.',
  'One contradiction is shown for each group of linked events. Another may appear once it is settled.',
  'Times are whole minutes. A clash of under a minute can be missed.',
  'It gives no estimates and no odds, and does not say who is likelier to be right.',
  'It is not for scheduling, safety, legal, medical or other decisions where a wrong time could do harm.',
];

export function HelpPages({ page }: { page: HelpPage }) {
  const helpKey = usePrefs((p) => p.helpKey);
  const bodies: Record<HelpPage, ReactNode> = {
    graph: (
      <dl className="marks">
        {MARKS.map(([mark, title, text]) => (
          <div key={mark}>
            <dt>
              <Sample of={mark} /> {title}
            </dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
    ),
    keys: (
      <>
        <dl className="keys">
          {KEYS.map(([key, does]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{does}</dd>
            </div>
          ))}
          <div>
            <dt>?</dt>
            <dd>Open this page{!helpKey && ' (turned off)'}</dd>
          </div>
        </dl>
        <label className="check">
          <input type="checkbox" checked={helpKey} onChange={(e) => setPrefs({ helpKey: e.target.checked })} /> Use the ? key
        </label>
      </>
    ),
    limits: (
      <ul className="bullets">
        {LIMITS.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    ),
  };
  return (
    <section className="help-page stack" aria-label="Help" id="help-page" tabIndex={-1}>
      <div className="dock-head">
        <h2>{TITLES[page]}</h2>
        <button type="button" onClick={() => closeDock('#help')}>
          Close
        </button>
      </div>
      {bodies[page]}
    </section>
  );
}

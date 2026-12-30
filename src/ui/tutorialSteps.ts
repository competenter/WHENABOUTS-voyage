import { create } from 'zustand';
import { emptyDraft, relationFrom } from '../interaction/statementDraft';
import { KEY, type KeyValue } from '../persistence/storage';
import { serialise } from '../persistence/schema';
import { PRACTICE, practice } from '../samples/practice';
import { createAppStore } from '../state/store';
import { getApp, showCase } from './appStore';
import { focusSoon } from './focus';
import { startView, suppose, useView, type View } from './viewStore';

interface Step {
  title: string;
  words: string[];
  /** What to do, for the steps that ask for something. */
  task?: string;
  /** Said once it has been done. */
  after?: string;
  /** How many statements the practice case has when the step starts. */
  statements: number;
  view: Partial<View>;
  /** The parts of the page outlined. */
  spot: string;
  /** What to bring into view, if not that: once the task is done, where it has one. */
  look?: string;
  /** Whether the task has been done. */
  done?: () => boolean;
  /** Does it. A step with several things to do does the next one. */
  act?: () => void;
}

const [, , FIREWORKS] = PRACTICE;

/** Which statements have been supposed wrong since the step began. */
const tried = new Set<string>();

const event = (id: string): Partial<View> => ({ pane: 'timeline', dock: { kind: 'event', id } });

export const STEPS: Step[] = [
  {
    title: 'What this is for',
    words: [
      'People say when things happened, but not exactly. Whenabouts works out every time that fits.',
      'This practice case is about a festival. Gates open, Drums start and Fireworks are events: things that happened.',
    ],
    statements: 2,
    view: { pane: 'timeline' },
    spot: '.event-name',
  },
  {
    title: 'What people said',
    words: [
      'Each statement keeps the person’s own words, then what Whenabouts takes them to mean.',
      'The gates opened at 18:00. The drums started 10 to 20 minutes later.',
    ],
    statements: 2,
    view: { pane: 'evidence' },
    spot: '#statement-s1, #statement-s2',
  },
  {
    title: 'Every time that fits',
    words: [
      'So the drums started somewhere from 18:10 to 18:20. The bar covers every minute that fits. It doesn’t favour the middle.',
      'Nobody has mentioned the fireworks yet, so they have no times.',
    ],
    statements: 2,
    view: { pane: 'timeline' },
    spot: '#row-e2',
  },
  {
    title: 'Add a statement',
    words: ['Someone says the fireworks came 30 to 45 minutes after the drums. The words are filled in.'],
    task: 'Put in 30 and 45, then choose Add statement.',
    after: 'Added. The fireworks now have times: 18:40 to 19:05.',
    statements: 2,
    view: {
      pane: 'evidence',
      writing: {
        of: null,
        draft: { ...emptyDraft, kind: 'between', a: 'e2', b: 'e3', clock: '', fromClock: '', toClock: '' },
        description: FIREWORKS!.description,
        tried: false,
        refused: null,
      },
    },
    spot: '.sentence',
    done: () => getApp().network.statements.length > 2,
    act: () => {
      const relation = relationFrom({ ...emptyDraft, kind: 'between', a: 'e2', b: 'e3', x: '30', y: '45' });
      getApp().addStatement(relation, FIREWORKS!.description);
      useView.setState({ writing: null });
    },
  },
  {
    title: 'Ask why',
    words: [
      'Each step moves along by what one statement allows. The top route takes the least time it can, the bottom route the most.',
    ],
    task: 'Choose Fireworks on the timeline to see its two routes.',
    after: 'Its routes are under the timeline. Each one ends where the bar does.',
    statements: 3,
    view: { pane: 'timeline' },
    spot: '#row-e3',
    look: '.one-side:not(.other)',
    done: () => {
      const { dock } = useView.getState();
      return dock?.kind === 'event' && dock.id === 'e3';
    },
    act: () => useView.setState(event('e3')),
  },
  {
    title: 'Clocks can be wrong',
    words: [
      'A camera at the gate showed 18:52 at the first firework, and it runs 4 to 6 minutes fast. So it was really 18:46 to 18:49.',
      'That also narrows the drums to 18:10 to 18:19.',
    ],
    statements: 5,
    view: { pane: 'timeline', tab: 'clocks', dock: { kind: 'clock', id: 'c1' } },
    spot: '.rulers',
  },
  {
    title: 'When people disagree',
    words: [
      'A neighbour says the fireworks had started by half past six. That can’t be true along with the camera. They miss by 16 minutes.',
      'Whenabouts doesn’t know who is wrong.',
    ],
    statements: 6,
    view: { pane: 'timeline', dock: { kind: 'conflict', index: 0 } },
    spot: '.two-sides',
    look: '.shortfall',
  },
  {
    title: 'Suppose someone is wrong',
    words: ['You can see the case worked out without one statement. Nothing changes until you say so.'],
    task: 'Try the camera reading, s5. Then try the neighbour, s6.',
    after:
      'Without s6 everything fits, and Fireworks is 18:46 to 18:49. That still doesn’t prove the neighbour wrong.',
    statements: 6,
    view: { pane: 'timeline', dock: { kind: 'conflict', index: 0 } },
    spot: '#preview-s5, #preview-s6',
    done: () => {
      const { dock } = useView.getState();
      if (dock?.kind === 'whatif' && dock.id) tried.add(dock.id);
      return tried.has('s6');
    },
    act: () => suppose(tried.has('s5') ? 's6' : 's5'),
  },
  {
    title: 'That’s all of it',
    words: [
      'Write down what you were told, look at what fits, ask why, and try being wrong.',
      'If a statement is mistaken and nothing contradicts it, Whenabouts can’t tell. You can come back to this from Help.',
    ],
    statements: 5,
    view: event('e3'),
    spot: '#help',
  },
];

interface Tutorial {
  step: number | null;
  /** Folded to one line, to see more of a small screen. */
  folded: boolean;
}

export const useTutorial = create<Tutorial>(() => ({ step: null, folded: false }));

let left: { view: View; focus: string } | null = null;

export function goToStep(step: number) {
  const { statements, view } = STEPS[step]!;
  const kept = new Map([[KEY, serialise(practice(statements))]]);
  const memory: KeyValue = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) };
  tried.clear();
  showCase(createAppStore(memory));
  startView(view);
  useTutorial.setState({ step, folded: false });
}

/** Starts it, to come back in the end to what was open and to the control given. */
export function startTutorial(focus: string) {
  if (useTutorial.getState().step === null) left = { view: useView.getState(), focus };
  goToStep(0);
}

export function leaveTutorial(...focus: string[]) {
  useTutorial.setState({ step: null });
  showCase(null);
  if (left) startView(left.view);
  focusSoon(...focus, left?.focus ?? '#help', '#help');
  left = null;
}

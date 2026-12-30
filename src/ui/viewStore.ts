import { create } from 'zustand';
import { ORIGIN, type ClockId, type EventId, type Network, type ResetId, type Statement, type StatementId } from '../engine';
import type { Draft } from '../interaction/statementDraft';
import { focusSoon } from './focus';

export type Tab = 'statements' | 'events' | 'clocks';
export type HelpPage = 'graph' | 'keys' | 'limits';

/** The one thing explained under the graph. */
export type Dock =
  | { kind: 'event'; id: EventId }
  | { kind: 'conflict'; index: number }
  /** Which statement is supposed wrong, or null to choose one. */
  | { kind: 'whatif'; id: StatementId | null }
  | { kind: 'clock'; id: ClockId }
  | { kind: 'help'; page: HelpPage };

/** A statement being written. It outlasts the form, so that looking elsewhere loses nothing. */
export interface Writing {
  /** The statement being edited, or null for a new one. */
  of: Statement | null;
  draft: Draft;
  description: string;
  tried: boolean;
  refused: string | null;
}

export interface View {
  /** Which half is on screen where only one fits. */
  pane: 'evidence' | 'timeline';
  tab: Tab;
  writing: Writing | null;
  /** The form for a reset, in place of the list of clocks. */
  resetting: { clock: ClockId; reset?: ResetId } | null;
  show: 'graph' | 'table';
  /** The event that each group with no clock time is measured from. */
  references: Record<EventId, EventId>;
  dock: Dock | null;
  /** What to go back to when a what-if, contradiction or help page closes. */
  under: Dock | null;
  /** The statement last saved or switched, for the note about it. */
  touched: StatementId | null;
  /** The case as it was left by making a what-if real, so that the note about it lasts only that long. */
  applied: { id: StatementId; network: Network } | null;
  /** The case that a what-if could not be applied to, because another tab has saved since. */
  refused: Network | null;
  /** Explanations, and the parts of them, that are open. They stay open from one what-if to the next. */
  why: ReadonlySet<string>;
}

const START: View = {
  pane: 'timeline',
  tab: 'statements',
  writing: null,
  resetting: null,
  show: 'graph',
  references: {},
  dock: null,
  under: null,
  touched: null,
  applied: null,
  refused: null,
  why: new Set(),
};

export const useView = create<View>(() => START);
export const startView = (change: Partial<View> = {}) => useView.setState({ ...START, ...change }, true);

/** Closes whatever belonged to the case that was there before. */
export const closeViews = () => startView({ pane: useView.getState().pane });

/** Changes what is on screen, then moves focus to it. */
export function reveal(change: Partial<View>, ...selectors: string[]) {
  useView.setState(change);
  focusSoon(...selectors);
}

export function openDock(dock: Dock, ...selectors: string[]) {
  const { dock: now, under } = useView.getState();
  const keep = now?.kind === 'event' || now?.kind === 'clock' || (now?.kind === 'conflict' && dock.kind !== 'conflict');
  reveal({ dock, under: keep ? now : under, pane: 'timeline' }, ...selectors, '#dock');
}

export function closeDock(...selectors: string[]) {
  reveal({ dock: useView.getState().under, under: null }, ...selectors, '#dock');
}

export function selectEvent(id: EventId) {
  useView.setState({ dock: { kind: 'event', id }, under: null });
  // On a small screen the reasons may be further down the page than can be seen.
  requestAnimationFrame(() => {
    const dock = document.getElementById('dock');
    const long = document.documentElement.scrollHeight > window.innerHeight + 1;
    if (dock && long && dock.getBoundingClientRect().top > window.innerHeight * 0.6) dock.scrollIntoView({ block: 'start' });
  });
}
export const inspectClock = (id: ClockId) => openDock({ kind: 'clock', id });
export const goToContradiction = (index = 0) => openDock({ kind: 'conflict', index }, '#contradictions');
export const explore = () => openDock({ kind: 'whatif', id: null }, '#what-if');
export const suppose = (id: StatementId) => openDock({ kind: 'whatif', id }, '#what-if-result');

export const goToStatement = (id: StatementId, part: 'edit' | 'use' = 'edit') =>
  reveal({ pane: 'evidence', tab: 'statements', writing: null }, `#${part}-${id}`);

export const goToClocks = () => reveal({ pane: 'evidence', tab: 'clocks', resetting: null }, '#new-clock');

/** Opens a clock at one of its resets, where the reset can be changed or removed. */
export function goToReset(clock: ClockId, reset: ResetId) {
  openDock({ kind: 'clock', id: clock }, `#edit-reset-${reset}`);
}

/** The explanation of one event's times: on the clock, or measured from another event. */
export const whyKey = (reference: string, event: EventId) => `why-${reference === ORIGIN ? '' : `${reference}-`}${event}`;

export function setWhy(key: string, open: boolean) {
  const { why } = useView.getState();
  if (why.has(key) === open) return;
  const next = new Set(why);
  if (open) next.add(key);
  else next.delete(key);
  useView.setState({ why: next });
}

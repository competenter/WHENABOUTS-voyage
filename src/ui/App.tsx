import { useEffect, useLayoutEffect, useMemo } from 'react';
import { statementsOf, suspects, troubles, type Network, type Solution } from '../engine';
import { ownCase, useApp } from './appStore';
import { useEditorFollows } from './Composer';
import { Dialog } from './Dialog';
import { EvidencePane } from './EvidencePane';
import { explain } from './explained';
import { isEmpty } from './files';
import { focusSoon } from './focus';
import { HelpPages, showHelp } from './Help';
import { Icon } from './Icon';
import { Hatch } from './marks';
import { Notices } from './Notices';
import { usePrefs } from './prefs';
import { Stage } from './Stage';
import { StartScreen } from './StartScreen';
import { TopBar } from './TopBar';
import { Tutorial } from './Tutorial';
import { useTutorial } from './tutorialSteps';
import { closeDock, useView, type Dock } from './viewStore';
import { useComparison } from './WhatIf';

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement ||
  target instanceof HTMLSelectElement ||
  (target instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'button', 'range'].includes(target.type));

/** An empty box has no typing of its own to undo, as just after adding an event. */
const hasTyping = (target: EventTarget | null) =>
  isTyping(target) && !(target instanceof HTMLSelectElement) && (target as HTMLInputElement).value !== '';

function useKeys() {
  const undo = useApp((s) => s.undo);
  const redo = useApp((s) => s.redo);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === '?' && !e.defaultPrevented && !isTyping(e.target) && usePrefs.getState().helpKey) {
        e.preventDefault();
        return showHelp('keys');
      }
      if (e.key === 'Escape' && !e.defaultPrevented && !isTyping(e.target)) {
        const { dock } = useView.getState();
        if (dock?.kind === 'whatif') return closeDock('#contradictions');
        if (dock?.kind === 'help') return closeDock('#help');
      }
      // Text boxes keep their own undo.
      if (!(e.metaKey || e.ctrlKey) || e.altKey || hasTyping(e.target)) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      e.preventDefault();
      const focused = document.activeElement;
      if (key === 'y' || e.shiftKey) redo();
      else undo();
      requestAnimationFrame(() => {
        if (focused && !focused.isConnected) focusSoon('#timeline', '#new-event');
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);
}

/** Whether what is open still belongs to anything in the case. */
function stands(dock: Dock | null, network: Network, solution: Solution): Dock | null {
  if (dock?.kind === 'event') return network.events.some((e) => e.id === dock.id) ? dock : null;
  if (dock?.kind === 'clock') return network.clocks.some((c) => c.id === dock.id) ? dock : null;
  if (dock?.kind === 'conflict') {
    const count = troubles(solution).length;
    return count === 0 ? null : dock.index < count ? dock : { kind: 'conflict', index: 0 };
  }
  if (dock?.kind === 'whatif' && dock.id !== null && !suspects(network, solution).some((s) => s.statementId === dock.id)) {
    return { kind: 'whatif', id: null };
  }
  return dock;
}

export function App() {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const { pane, dock: opened, under, references } = useView();
  const step = useTutorial((t) => t.step);
  useKeys();
  useEditorFollows();
  // Where the page scrolls as one, the other half starts from its top. Moving focus may then go further.
  useLayoutEffect(() => {
    scrollTo(0, 0);
  }, [pane]);

  const dock = useMemo(
    () =>
      stands(opened, network, solution) ??
      stands(under, network, solution) ??
      (troubles(solution).length > 0 ? ({ kind: 'conflict', index: 0 } as const) : null),
    [opened, under, network, solution],
  );
  // What was open about something deleted stays closed, so that undo or a new event is not picked up by surprise.
  useEffect(() => {
    if (opened && !stands(opened, network, solution)) useView.setState({ dock: stands(under, network, solution), under: null });
  }, [opened, under, network, solution]);

  const explained = useMemo(() => (dock?.kind === 'event' ? explain(solution, dock.id, references) : null), [solution, dock, references]);
  const roles = useMemo(
    () => ({
      earliest: new Set(explained?.earliest?.steps.flatMap(statementsOf)),
      latest: new Set(explained?.latest?.steps.flatMap(statementsOf)),
    }),
    [explained],
  );
  const left = dock?.kind === 'whatif' ? dock.id : null;
  const comparison = useComparison(left);

  if (isEmpty(network)) {
    return (
      <div className="app first">
        <Hatch />
        <TopBar practice={false} headline />
        <Notices />
        {dock?.kind === 'help' && (
          <div className="dock">
            <HelpPages page={dock.page} />
          </div>
        )}
        <StartScreen />
        <Dialog />
      </div>
    );
  }

  const show = (next: 'evidence' | 'timeline') => () => useView.setState({ pane: next });
  return (
    <div className="app" data-pane={pane}>
      <Hatch />
      <a className="skip" href="#timeline" onClick={(e) => skip(e, 'timeline', '#timeline')}>
        Skip to timeline
      </a>
      <a className="skip" href="#evidence-panel" onClick={(e) => skip(e, 'evidence', '#evidence [aria-selected="true"]')}>
        Skip to what you’ve been told
      </a>
      <TopBar practice={step !== null} headline={false} />
      <Notices />
      <main>
        <EvidencePane roles={roles} left={left} />
        <Stage dock={dock} explained={explained} comparison={comparison} />
      </main>
      {step !== null && <Tutorial key={step} step={step} returning={!isEmpty(ownCase())} />}
      <nav className="bottom" aria-label="Show">
        <button type="button" aria-pressed={pane === 'evidence'} onClick={show('evidence')}>
          <Icon name="evidence" size={20} /> What you’ve been told
        </button>
        <button type="button" aria-pressed={pane === 'timeline'} onClick={show('timeline')}>
          <Icon name="time" size={20} /> Timeline
        </button>
      </nav>
      <Dialog />
    </div>
  );
}

function skip(e: React.MouseEvent, pane: 'evidence' | 'timeline', to: string) {
  e.preventDefault();
  useView.setState({ pane });
  focusSoon(to);
}

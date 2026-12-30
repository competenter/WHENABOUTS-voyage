import { useEffect, type KeyboardEvent } from 'react';
import { useApp } from './appStore';
import { ClocksPanel } from './ClocksPanel';
import { Composer, current } from './Composer';
import { EventsPanel } from './EventsPanel';
import { focusSoon } from './focus';
import { Receipt } from './Receipt';
import { ResetForm } from './ResetForm';
import { StatementList, type Roles } from './StatementList';
import { reveal, useView, type Tab } from './viewStore';

const TABS: [Tab, string][] = [
  ['statements', 'Statements'],
  ['events', 'Events'],
  ['clocks', 'Clocks'],
];

export function EvidencePane({ roles, left }: { roles: Roles; left: string | null }) {
  const network = useApp((s) => s.network);
  const { tab, writing, resetting } = useView();
  const form = writing && (!writing.of || current(network, writing.of)) ? writing : null;
  const clock = network.clocks.find((c) => c.id === resetting?.clock);
  const reset = resetting?.reset;
  const known = clock && (reset === undefined || clock.resets?.some((r) => r.id === reset));

  useEffect(() => {
    if (resetting && !known) useView.setState({ resetting: null });
  }, [resetting, known]);

  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = TABS.findIndex(([key]) => key === tab);
    const [next] = TABS[(at + step + TABS.length) % TABS.length]!;
    useView.setState({ tab: next });
    focusSoon(`#tab-${next}`);
  };

  return (
    <section className="evidence" id="evidence" aria-label="What you’ve been told">
      <div className="tabs" role="tablist" aria-label="What you’ve been told" onKeyDown={onKey}>
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls="evidence-panel"
            tabIndex={tab === key ? 0 : -1}
            onClick={() => useView.setState({ tab: key })}
          >
            <span>
              {label} <span>{network[key].length}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="panel" role="tabpanel" id="evidence-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'statements' && (form ? <Composer writing={form} /> : <StatementList roles={roles} left={left} />)}
        {tab === 'events' && <EventsPanel />}
        {tab === 'clocks' && !known && <ClocksPanel />}
        {known && (
          // Kept while another list is looked at, so that nothing filled in is lost.
          <section aria-label="Reset" hidden={tab !== 'clocks'}>
            <ResetForm
              key={`${clock.id} ${reset}`}
              clock={clock}
              resetId={reset}
              onClose={() =>
                reveal(
                  { resetting: null, dock: { kind: 'clock', id: clock.id }, pane: 'timeline' },
                  reset === undefined ? `#add-reset-${clock.id}` : `#edit-reset-${reset}`,
                  `#add-reset-${clock.id}`,
                )
              }
            />
          </section>
        )}
      </div>
      <Receipt />
    </section>
  );
}

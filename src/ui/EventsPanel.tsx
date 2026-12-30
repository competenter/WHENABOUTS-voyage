import { useState } from 'react';
import { absoluteWindow, relationEvents, type TimelineEvent } from '../engine';
import { isGenerated, mentions, namesIn } from '../interaction/wording';
import { getApp, useApp } from './appStore';
import { focusSoon } from './focus';
import { timeText } from './format';
import { Icon } from './Icon';
import { AddForm, RenameForm } from './NameForms';
import { Said } from './Said';
import { selectEvent, useView } from './viewStore';

/** Said beside an event just renamed, about wording that was left alone. */
interface Renamed {
  eventId: string;
  revision: number;
  check: string[];
}

const listed = (ids: string[]) =>
  ids.length > 8 ? `${ids.slice(0, 8).join(', ')} and ${ids.length - 8} more` : ids.join(', ');

export function EventsPanel() {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const addEvent = useApp((s) => s.addEvent);
  const removeEvent = useApp((s) => s.removeEvent);
  const renameEvent = useApp((s) => s.renameEvent);
  const revision = useApp((s) => s.revision);
  const open = useView((v) => (v.dock?.kind === 'event' ? v.dock.id : null));
  const [renaming, setRenaming] = useState<TimelineEvent | null>(null);
  const [renamed, setRenamed] = useState<Renamed | null>(null);
  // An editor belongs to one name of one event, so it closes if undo or another tab changes that.
  if (renaming && !network.events.some((e) => e.id === renaming.id && e.name === renaming.name)) setRenaming(null);

  const finish = (event: TimelineEvent, saved: boolean) => {
    setRenaming(null);
    focusSoon(`#rename-${event.id}`);
    const { network, revision } = getApp();
    const now = network.events.find((e) => e.id === event.id);
    if (!saved || !now || now.name === event.name) return;
    const check = network.statements
      .filter(
        (s) =>
          !isGenerated(s, namesIn(network)) &&
          (relationEvents(s.relation).includes(event.id) || mentions(s.description, event.name)),
      )
      .map((s) => s.id);
    setRenamed({ eventId: event.id, revision, check });
  };

  return (
    <section aria-label="Events">
      <div className="panel-head">
        <AddForm id="new-event" label="What else happened?" button="Add event" hint="An event, such as Gates open" add={addEvent} />
      </div>
      <div className="scroller">
        <ul className="list">
          {network.events.map((event, index) => {
            const uses = network.statements.filter((s) => relationEvents(s.relation).includes(event.id)).length;
            const reset = network.clocks.filter((c) => c.resets?.some((r) => r.event === event.id)).map((c) => c.name);
            if (renaming?.id === event.id) {
              return (
                <li key={event.id}>
                  <RenameForm current={event.name} save={(next) => renameEvent(event.id, next)} onClose={(saved) => finish(event, saved)} />
                </li>
              );
            }
            return (
              <li key={event.id} className={open === event.id ? 'open' : undefined}>
                <div>
                  <button type="button" className="name-button" aria-pressed={open === event.id} onClick={() => selectEvent(event.id)}>
                    {event.name}
                  </button>
                  <small>
                    {uses === 0 ? 'Nothing said about it yet' : <Said>{timeText(absoluteWindow(solution, event.id))}</Said>}
                    {uses > 0 && ` · ${uses} ${uses === 1 ? 'statement' : 'statements'}`}
                  </small>
                  {reset.length > 0 && (
                    <small>{`reset of ${reset.join(', ')}. To delete this event, remove that reset first, under Clocks.`}</small>
                  )}
                </div>
                <span className="actions">
                  <button
                    type="button"
                    className="icon quiet"
                    aria-label={`Rename event ${event.name}`}
                    title="Rename"
                    id={`rename-${event.id}`}
                    onClick={() => {
                      setRenamed(null);
                      setRenaming(event);
                    }}
                  >
                    <Icon name="edit" />
                  </button>
                  <button
                    type="button"
                    className="icon quiet"
                    aria-label={`Delete event ${event.name}`}
                    title={uses > 0 ? `Delete, with ${uses} ${uses === 1 ? 'statement' : 'statements'}. Undo restores them.` : 'Delete. Undo restores it.'}
                    id={`delete-${event.id}`}
                    disabled={reset.length > 0}
                    onClick={() => {
                      const neighbour = network.events[index + 1] ?? network.events[index - 1];
                      removeEvent(event.id);
                      focusSoon(...(neighbour ? [`#delete-${neighbour.id}`] : []), '#new-event');
                    }}
                  >
                    <Icon name="bin" />
                  </button>
                </span>
                <div className="across" aria-live="polite">
                  {renamed?.eventId === event.id && renamed.revision === revision && renamed.check.length > 0 && (
                    <p className="hint">Renamed. Your own wording was left as written, so check {listed(renamed.check)}.</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

import { useState } from 'react';
import {
  clockHistory,
  describeAhead,
  describeRate,
  flip,
  isUnassigned,
  shortfall,
  type Bounds,
  type Clock,
} from '../engine';
import { about, clashOf, correctionWindow } from '../interaction/clockView';
import { howOften } from '../interaction/resetView';
import { getApp, useApp } from './appStore';
import { focusSoon } from './focus';
import { Gauge } from './Gauge';
import { Icon } from './Icon';
import { AddForm, RenameForm } from './NameForms';
import { closeDock, inspectClock, useView } from './viewStore';

export function ClocksPanel() {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const addClock = useApp((s) => s.addClock);
  const renameClock = useApp((s) => s.renameClock);
  const removeClock = useApp((s) => s.removeClock);
  const open = useView((v) => (v.dock?.kind === 'clock' ? v.dock.id : null));
  const [renaming, setRenaming] = useState<Clock | null>(null);
  // An editor belongs to one name of one clock, as in the events list.
  if (renaming && !network.clocks.some((c) => c.id === renaming.id && c.name === renaming.name)) setRenaming(null);

  const summary = (clock: Clock): { text: string; ahead: Bounds | null } => {
    if (clock.resets) {
      const bad = solution.clashes.some((c) => c.clockId === clock.id);
      const unplaced = about(network, clock.id).filter((s) => isUnassigned(s.relation)).length;
      const text = `Reset ${howOften(clock.resets.length)}${bad ? ', one part’s statements disagree' : ''}${unplaced ? `, ${unplaced} not placed` : ''}`;
      return { text, ahead: null };
    }
    if (clashOf(solution, clock.id)) return { text: 'Its statements disagree', ahead: null };
    const window = correctionWindow(solution, clock.id);
    if (window.status === 'conflicted') return { text: 'In a contradiction', ahead: null };
    const ahead = window.status === 'absolute' ? flip(window.bounds) : null;
    if (clock.drift) {
      const history = clockHistory(network, solution, clock.id);
      const misses = history && shortfall(history) > 0;
      return { text: `Drifts ${describeRate(clock.drift)}${misses ? ', but its readings do not quite fit' : ''}`, ahead: null };
    }
    return ahead ? { text: describeAhead(ahead), ahead } : { text: 'Error not known', ahead: null };
  };
  const summaries = network.clocks.map(summary);
  const reach = Math.max(10, ...summaries.flatMap(({ ahead }) => [Math.abs(ahead?.min ?? 0), Math.abs(ahead?.max ?? 0)]));

  return (
    <section aria-label="Clocks">
      <div className="panel-head">
        <AddForm id="new-clock" label="Which clock might be wrong?" button="Add clock" hint="Such as Gate camera" add={addClock} />
      </div>
      <div className="scroller">
        {network.clocks.length === 0 ? (
          <div className="nothing">
            <p>
              A camera, till or watch that may be wrong. Add it here, then say what it showed. Each is taken to be wrong by
              the same amount throughout, unless you say that it drifts or was reset.
            </p>
          </div>
        ) : (
          <p className="gauge-key" aria-hidden="true">
            <span>slow</span>
            <span>right</span>
            <span>fast</span>
          </p>
        )}
        <ul className="list">
          {network.clocks.map((clock, index) => {
            if (renaming?.id === clock.id) {
              return (
                <li key={clock.id}>
                  <RenameForm
                    current={clock.name}
                    save={(next) => renameClock(clock.id, next)}
                    onClose={() => {
                      setRenaming(null);
                      focusSoon(`#rename-clock-${clock.id}`);
                    }}
                  />
                </li>
              );
            }
            const readings = about(network, clock.id).filter((s) => s.relation.kind === 'reading').length;
            const bad = solution.clashes.some((c) => c.clockId === clock.id);
            const { text, ahead } = summaries[index]!;
            return (
              <li key={clock.id} className={bad ? 'clash' : open === clock.id ? 'open' : undefined}>
                <button
                  type="button"
                  className="name-button"
                  id={`open-clock-${clock.id}`}
                  aria-pressed={open === clock.id}
                  onClick={() => (open === clock.id ? closeDock() : inspectClock(clock.id))}
                >
                  {clock.name}
                </button>
                <span className="actions">
                  <button
                    type="button"
                    className="icon quiet"
                    id={`rename-clock-${clock.id}`}
                    aria-label={`Rename clock ${clock.name}`}
                    title="Rename"
                    onClick={() => setRenaming(clock)}
                  >
                    <Icon name="edit" />
                  </button>
                  <button
                    type="button"
                    className="icon quiet"
                    id={`delete-clock-${clock.id}`}
                    aria-label={`Delete clock ${clock.name}`}
                    title="Delete, with its statements. Undo restores them."
                    onClick={() => {
                      const { clocks } = getApp().network;
                      const neighbour = clocks[index + 1] ?? clocks[index - 1];
                      removeClock(clock.id);
                      focusSoon(...(neighbour ? [`#delete-clock-${neighbour.id}`] : []), '#new-clock');
                    }}
                  >
                    <Icon name="bin" />
                  </button>
                </span>
                <div className="across gauge">
                  {clock.resets || clock.drift ? <strong className="across">{text}</strong> : (
                    <>
                      <Gauge ahead={ahead} reach={reach} />
                      <strong>{text}</strong>
                    </>
                  )}
                </div>
                <small className="across">
                  {readings} {readings === 1 ? 'reading' : 'readings'}
                  {bad && ', not in use'}
                </small>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

import { useState } from 'react';
import { absoluteWindow, relativeWindow } from '../engine';
import { setAside } from '../interaction/clockView';
import { useApp } from './appStore';
import { gapText, timeText } from './format';
import { Said } from './Said';
import { selectEvent, useView } from './viewStore';

export function TimesTable() {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const open = useView((v) => (v.dock?.kind === 'event' ? v.dock.id : null));
  const { events, clocks } = network;
  const [chosen, setChosen] = useState('');
  const reference = events.find((e) => e.id === chosen) ?? events[0];
  if (!reference) return null;

  return (
    <section aria-label="Possible times" className="times">
      <label className="row">
        Measured from
        <select value={reference.id} onChange={(e) => setChosen(e.target.value)}>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Event</th>
              <th>{clocks.length > 0 ? 'Possible true time' : 'Possible times'}</th>
              <th>From {reference.name}</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id} className={open === e.id ? 'selected' : undefined}>
                <th scope="row">
                  <button type="button" className="link" onClick={() => selectEvent(e.id)}>
                    {e.name}
                  </button>
                </th>
                <td>
                  <Said>{timeText(absoluteWindow(solution, e.id))}</Said>
                  {setAside(network, solution, e.id).map((clock) => (
                    <small key={clock.name}>{clock.name} is not in use: its statements disagree</small>
                  ))}
                </td>
                <td>{gapText(relativeWindow(solution, reference.id, e.id))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

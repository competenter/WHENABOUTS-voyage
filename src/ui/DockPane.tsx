import { useApp } from './appStore';
import type { Comparison } from '../interaction/comparison';
import type { Frame, Scale } from './axis';
import { ClockDock } from './ClockDock';
import { writeStatement } from './Composer';
import { Contradictions } from './Conflict';
import type { Explained } from './explained';
import { HelpPages } from './Help';
import { Key, Sample } from './marks';
import type { Dock } from './viewStore';
import { WhatIf } from './WhatIf';
import { WhyDock } from './WhyDock';

interface Props {
  dock: Dock | null;
  explained: Explained | null;
  comparison: Comparison | null;
  frame: Frame;
  axis: Scale | null;
  joined: boolean;
}

/** The one thing explained under the graph. */
export function DockPane({ dock, explained, comparison, frame, axis, joined }: Props) {
  const clocks = useApp((s) => s.network.clocks);
  if (dock?.kind === 'event' && explained) return <WhyDock key={explained.eventId} explained={explained} frame={frame} axis={axis} joined={joined} />;
  if (dock?.kind === 'conflict') return <Contradictions index={dock.index} frame={frame} axis={axis} joined={joined} />;
  if (dock?.kind === 'whatif') return <WhatIf chosen={dock.id} comparison={comparison} />;
  if (dock?.kind === 'help') return <HelpPages page={dock.page} />;
  const clock = dock?.kind === 'clock' && clocks.find((c) => c.id === dock.id);
  if (clock) return <ClockDock key={clock.id} clock={clock} frame={frame} axis={axis} />;
  return <Hint />;
}

function Hint() {
  const { statements, events, clocks } = useApp((s) => s.network);
  if (statements.length === 0) {
    return (
      <section aria-label="Next" className="stack">
        <h2>Nothing links these yet</h2>
        <p>
          {events.length > 1
            ? 'Say how two of them are related, or when one of them was, and their possible times will appear above.'
            : 'Say when it was, or add another event and say how the two are related.'}
        </p>
        <p>
          <button type="button" className="primary" onClick={() => writeStatement()}>
            Add the first statement
          </button>
        </p>
      </section>
    );
  }
  return (
    <section aria-label="Next" className="stack">
      <h2>Choose an event to see why its times are what they are</h2>
      <p>
        Everything you have entered fits together. That is not proof that it happened, and one wrong statement can rule out
        the true time.
      </p>
      <Key>
        <li>
          <Sample of="possible" /> Any minute in here fits
        </li>
        <li>
          <Sample of="exact" /> Only one time fits
        </li>
        <li>
          <Sample of="grip" /> Drag to try a time
        </li>
        {clocks.length > 0 && (
          <li>
            <Sample of="reading" /> What one clock says by itself
          </li>
        )}
      </Key>
    </section>
  );
}

import { useApp } from './appStore';
import { AddForm } from './NameForms';
import { OpenFile } from './OpenFile';
import { SAMPLES } from './samples';
import { startTutorial } from './tutorialSteps';
import { reveal } from './viewStore';

export function StartScreen() {
  const addEvent = useApp((s) => s.addEvent);
  return (
    <main className="start">
      <section aria-label="Getting started">
        <h1>Work out when it could have happened</h1>
        <p className="intro">
          Write down what people said and what the clocks showed. Whenabouts finds every time that fits, says why, and
          points out what can’t all be true. If someone is wrong, the real time may not be among them.
        </p>
        <AddForm
          id="new-event"
          label="What happened?"
          button="Add event"
          hint="An event, such as Gates open"
          add={(name) => {
            const problem = addEvent(name);
            if (!problem) reveal({ pane: 'evidence', tab: 'events' }, '#new-event');
            return problem;
          }}
        />
        <p className="hint">Add two or three, then say what you know about them.</p>
        <div className="offer">
          <button type="button" id="take-tutorial" onClick={() => startTutorial('#take-tutorial')}>
            Take the tutorial
          </button>
          <p className="hint">Nine short steps on a practice case. Leave whenever you like.</p>
        </div>
      </section>
      <section aria-label="Examples" className="examples">
        <Worked />
        <h2>Or open a finished one</h2>
        <ul>
          {SAMPLES.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={s.open}>
                <strong>{s.title}</strong> <span>{s.about}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="hint">
          Have a saved case? <OpenFile className="as-link" />
        </p>
      </section>
    </main>
  );
}

const x = (minute: number) => 100 + minute * 8;

/** Two statements and what follows from them, drawn as the app draws them. */
function Worked() {
  const step = (from: number, to: number, y: number, colour: string) => (
    <g style={{ stroke: colour, fill: colour }}>
      <line x1={x(from)} x2={x(to) - 6} y1={y} y2={y} strokeWidth="2.5" />
      <circle cx={x(from)} cy={y} r="3.5" stroke="none" />
      <path d={`M${x(to)} ${y}l-9 -5v10z`} stroke="none" />
      <line x1={x(to)} x2={x(to)} y1={y} y2="222" strokeWidth="1.5" />
    </g>
  );
  return (
    <svg
      className="worked"
      viewBox="58 0 370 246"
      role="img"
      aria-label="The gates opened at 18:00. The drums started at least 10 minutes and at most 20 minutes after. So the drums started from 18:10 to 18:20."
    >
      {[0, 15, 30].map((m) => (
        <g key={m} className="tick">
          <line x1={x(m)} x2={x(m)} y1="24" y2="240" />
          <text x={x(m)} y="14" textAnchor="middle">
            18:{String(m).padStart(2, '0')}
          </text>
        </g>
      ))}
      <line x1="60" x2="420" y1="24" y2="24" stroke="var(--edge)" />
      <line x1={x(0)} x2={x(0)} y1="56" y2="160" stroke="var(--ink)" strokeWidth="1.5" />
      <circle cx={x(0)} cy="56" r="5" fill="var(--ink)" />
      <text x={x(0) + 12} y="61">
        Gates open at 18:00
      </text>
      {step(0, 10, 108, 'var(--early)')}
      <text x={x(5)} y="99" textAnchor="middle" className="strong">
        +10
      </text>
      <text x={x(10) + 10} y="113">
        Drums at least 10 min after
      </text>
      {step(0, 20, 160, 'var(--late)')}
      <text x={x(15)} y="151" textAnchor="middle" className="strong">
        +20
      </text>
      <text x={x(20) + 10} y="165">
        and at most 20
      </text>
      <rect x={x(10)} y="203" width={x(20) - x(10)} height="18" fill="var(--possible-fill)" />
      <rect x={x(10) - 1} y="200" width="4" height="24" fill="var(--early)" />
      <rect x={x(20) - 3} y="200" width="4" height="24" fill="var(--late)" />
      <text x={x(10) - 10} y="217" textAnchor="end" className="strong">
        Drums start
      </text>
      <text x={x(20) + 10} y="217" className="strong">
        18:10 to 18:20
      </text>
    </svg>
  );
}

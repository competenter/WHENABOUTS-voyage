import { useEffect } from 'react';
import { useApp } from './appStore';
import { Icon } from './Icon';
import { goToStep, leaveTutorial, STEPS, useTutorial } from './tutorialSteps';
import { useView } from './viewStore';

/** Outlines the parts of the page a step is about, as they come and go. */
function useSpot(selector: string) {
  useEffect(() => {
    const mark = () => {
      const now = new Set(document.querySelectorAll(selector));
      for (const old of document.querySelectorAll('[data-spot]')) if (!now.has(old)) old.removeAttribute('data-spot');
      for (const element of now) element.setAttribute('data-spot', '');
    };
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(document.getElementById('root')!, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const old of document.querySelectorAll('[data-spot]')) old.removeAttribute('data-spot');
    };
  }, [selector]);
}

/** The tutorial's words, beside the real interface. It never covers it or holds focus. */
export function Tutorial({ step, returning }: { step: number; returning: boolean }) {
  const { title, words, task, after, spot, look, done, act } = STEPS[step]!;
  const folded = useTutorial((t) => t.folded);
  // Read again whenever the practice case or what is open changes.
  useApp((s) => s.revision);
  useView();
  const finished = done?.() ?? false;
  const last = step === STEPS.length - 1;
  useSpot(spot);
  useEffect(() => document.getElementById('coach')?.focus({ preventScroll: true }), []);
  const shown = look && (finished || !done) ? look : spot;
  useEffect(() => {
    const frame = requestAnimationFrame(() => document.querySelector(shown)?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [shown]);

  return (
    <section className={folded ? 'coach folded' : 'coach'} aria-label="Tutorial">
      <div className="coach-head">
        <p>
          Tutorial, step {step + 1} of {STEPS.length}
        </p>
        <button type="button" className="link" onClick={() => leaveTutorial()}>
          {last ? 'Close' : 'Skip the rest'}
        </button>
        <button
          type="button"
          className="icon fold"
          aria-expanded={!folded}
          aria-label={folded ? 'Show the tutorial' : 'Fold the tutorial away'}
          onClick={() => useTutorial.setState({ folded: !folded })}
        >
          <Icon name="down" />
        </button>
      </div>
      <div className="steps" aria-hidden="true">
        {STEPS.map((s, i) => (
          <span key={s.title} className={i <= step ? 'past' : undefined} />
        ))}
      </div>
      <div className="coach-body">
        <h2 id="coach" tabIndex={-1}>
          {title}
        </h2>
        {words.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <div aria-live="polite">{task && <p className="task">{finished ? after : task}</p>}</div>
      </div>
      <p className="row">
        {last ? (
          <button type="button" className="primary" onClick={() => (returning ? leaveTutorial() : leaveTutorial('#new-event'))}>
            {returning ? 'Back to my case' : 'Start your own case'}
          </button>
        ) : (
          <button type="button" className="primary" onClick={() => goToStep(step + 1)}>
            Next
          </button>
        )}
        {step > 0 && (
          <button type="button" onClick={() => goToStep(step - 1)}>
            Back
          </button>
        )}
        {act && !finished && (
          <button type="button" onClick={act}>
            Do it for me
          </button>
        )}
      </p>
    </section>
  );
}

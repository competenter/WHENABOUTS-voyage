import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { DRIFT_PERIODS, driftAllowed, formatSeconds, rateError, type Clock, type DriftRate, type Reset } from '../engine';
import { useApp } from './appStore';

const DAY = 1440;

const fieldsOf = (drift: DriftRate | undefined) => ({
  mode: drift ? 'drifts' : 'constant',
  seconds: drift ? String(drift.seconds) : '',
  per: drift?.per ?? ('day' as DriftRate['per']),
});

/**
 * Whether a clock drifts, and how fast at most. For a part of its history that a
 * reset began, `part` names it.
 */
export function DriftForm({ clock, reset, part }: { clock: Clock; reset?: Reset; part?: string }) {
  const setDrift = useApp((s) => s.setDrift);
  const drift = reset ? reset.drift : clock.drift;
  const [fields, setFields] = useState(() => fieldsOf(drift));
  const [saved, setSaved] = useState(drift);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();
  // Undo, or a save, may change the rate while this is open.
  if (saved !== drift) {
    setSaved(drift);
    setFields(fieldsOf(drift));
    setError(null);
  }

  const drifts = fields.mode === 'drifts';
  const rate: DriftRate = { seconds: /^\s*\d+\s*$/.test(fields.seconds) ? Number(fields.seconds) : NaN, per: fields.per };
  const usable = drifts && !rateError(rate);
  const set = (change: Partial<typeof fields>) => {
    setFields({ ...fields, ...change });
    setError(null);
  };

  return (
    <form
      noValidate
      className="drift-form"
      aria-label={`Drift of ${part ?? clock.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        const problem = setDrift(clock.id, drifts ? rate : null, reset?.id);
        flushSync(() => setError(problem));
        if (problem) input.current?.focus();
      }}
    >
      <label className="field">
        <span>Its error</span>
        <select value={fields.mode} onChange={(e) => set({ mode: e.target.value })}>
          <option value="constant">is constant</option>
          <option value="drifts">drifts</option>
        </select>
      </label>
      {drifts && (
        <>
          <label className="field short">
            <span>By at most (seconds)</span>
            <input
              ref={input}
              inputMode="numeric"
              value={fields.seconds}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(e) => set({ seconds: e.target.value })}
            />
          </label>
          <label className="field short">
            <span>In each</span>
            <select value={fields.per} onChange={(e) => set({ per: e.target.value as DriftRate['per'] })}>
              {DRIFT_PERIODS.map((per) => (
                <option key={per}>{per}</option>
              ))}
            </select>
          </label>
        </>
      )}
      <button>Save drift</button>
      {error && (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      )}
      {drifts && (
        <p className="hint">
          {usable &&
            `That allows ${formatSeconds(driftAllowed(DAY, rate))} in a day and ${formatSeconds(driftAllowed(7 * DAY, rate))} in a week, either way. `}
          Give a rate you are sure it never passes. Too low a rate can rule out what really happened.
        </p>
      )}
    </form>
  );
}

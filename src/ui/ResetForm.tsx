import { useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { DRIFT_PERIODS, epochName, type Clock, type DriftRate, type ResetId } from '../engine';
import {
  carryingDrift,
  draftOfReset,
  editable,
  emptyResetDraft,
  openTime,
  readResetDraft,
  restate,
  type Moment,
  type ResetDraft,
  type ResetErrors,
  type ResetField,
} from '../interaction/resetDraft';
import { needingSide, suggestedSides, type FactName, type Placement, type ResetChanges } from '../interaction/resets';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import { Id } from './Said';

const NEW = '';

function unusedName(wanted: string, taken: string[]): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  let name = wanted;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${wanted} ${n}`;
  return name;
}

const LABELS: Record<ResetField, string> = {
  from: 'When it happened',
  to: 'Until',
  showed: 'Just before, it showed',
  setTo: 'It was set to',
  within: 'Right afterwards to within',
  seconds: 'Drift',
};

const SIDES: [Placement, string][] = [
  ['before', 'before'],
  ['after', 'after'],
  ['unsure', 'not sure'],
];

/** Adds a reset to a clock, or, given one, changes what is said about it. */
export function ResetForm({ clock, resetId, onClose }: { clock: Clock; resetId?: ResetId; onClose: () => void }) {
  const network = useApp((s) => s.network);
  const addReset = useApp((s) => s.addReset);
  const changeReset = useApp((s) => s.changeReset);
  const name = namesIn(network);
  const resets = clock.resets ?? [];
  const editing = resetId !== undefined;

  const [position, setPosition] = useState(resets.length);
  const [draft, setDraft] = useState<ResetDraft>(() =>
    editing ? draftOfReset(network, clock.id, resetId) : carryingDrift(emptyResetDraft, resets.at(-1)?.drift ?? clock.drift),
  );
  const [initial] = useState(draft);
  const [event, setEvent] = useState(NEW);
  const [eventName, setEventName] = useState('');
  /** Sides the user has chosen. The rest follow what the evidence allows. */
  const [chosen, setChosen] = useState<Record<string, Placement>>({});
  const [errors, setErrors] = useState<ResetErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();

  const can = editing ? editable(network, clock.id, resetId) : { when: true, showed: true, setTo: true, within: true };
  const openEnded = editing && openTime(network, clock.id, resetId);
  const read = readResetDraft(draft);
  const whenKey = JSON.stringify(read.facts.when);
  const pending = editing ? [] : needingSide(network, clock.id, position);
  const suggested = useMemo(
    () => (editing ? {} : suggestedSides(network, clock.id, position, JSON.parse(whenKey))),
    [editing, network, clock.id, position, whenKey],
  );
  const sides = { ...suggested, ...chosen };
  /** Used for a new event left unnamed, with a number if that is taken. */
  const defaultName = unusedName(`${clock.name} put right`, network.events.map((e) => e.name));

  const set = (change: Partial<ResetDraft>) => {
    setDraft({ ...draft, ...change });
    setProblem(null);
  };
  const invalid = (field: ResetField) => (errors[field] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${field}` } : {});
  const message = (field: ResetField) =>
    errors[field] && (
      <p className="field-error" id={`${id}-${field}`}>
        {errors[field]}
      </p>
    );

  const save = () => {
    const found = read.errors;
    let failed: string | null = null;
    if (Object.keys(found).length === 0) {
      if (editing) {
        // Only what was changed in the form is saved, so nothing else is rewritten.
        const changes: ResetChanges = {};
        const moved = (keys: (keyof ResetDraft)[]) => keys.some((k) => JSON.stringify(draft[k]) !== JSON.stringify(initial[k]));
        if (moved(['whenKind', 'from', 'to'])) changes.when = read.facts.when;
        if (moved(['showed'])) changes.showed = read.facts.showed;
        if (moved(['setTo'])) changes.setTo = read.facts.setTo;
        if (moved(['what', 'within'])) changes.within = read.facts.within;
        if (moved(['reason'])) changes.reason = draft.reason;
        failed = changeReset(clock.id, resetId, changes);
      } else {
        failed = addReset(clock.id, event === NEW ? { name: eventName.trim() || defaultName } : { id: event }, {
          ...read.facts,
          reason: draft.reason,
          drift: read.drift,
          position,
          placements: sides,
        });
      }
    }
    flushSync(() => {
      setErrors(found);
      setProblem(failed);
    });
    if (Object.keys(found).length === 0 && !failed) return onClose();
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  };

  const moment = (field: 'from' | 'to' | 'showed' | 'setTo', label: string, fact: FactName) => {
    const value: Moment = draft[field];
    return (
      <fieldset className="moment" disabled={!can[fact]}>
        <legend>{label}</legend>
        <label className="field short">
          <span>Day</span>
          <input inputMode="numeric" value={value.day} onChange={(e) => set({ [field]: { ...value, day: e.target.value } })} />
        </label>
        <label className="field short">
          <span>Time</span>
          <input
            placeholder="HH:MM"
            value={value.time}
            {...invalid(field)}
            onChange={(e) => set({ [field]: { ...value, time: e.target.value } })}
          />
        </label>
        {message(field)}
      </fieldset>
    );
  };

  const several = (fact: FactName) =>
    !can[fact] && <p className="hint">Change this in the list of statements, where it is said more fully.</p>;

  const names = (index: number) => epochName(clock, index, name);
  const failing = (Object.keys(errors) as ResetField[]).map((f) => LABELS[f]).join(', ');
  const title = editing ? `Change the reset of ${clock.name}` : `Reset or put right: ${clock.name}`;

  return (
    <form
      ref={form}
      noValidate
      className="composer reset-form"
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="body">
        <h2>{title}</h2>

      {!editing && (
        <>
          <label className="field">
            <span>The moment it happened</span>
            <select autoFocus value={event} onChange={(e) => setEvent(e.target.value)}>
              <option value={NEW}>A new event</option>
              {network.events
                .filter((x) => !resets.some((r) => r.event === x.id))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </label>
          {event === NEW && (
            <label className="field">
              <span>Name of the new event</span>
              <input value={eventName} placeholder={defaultName} onChange={(e) => setEventName(e.target.value)} />
            </label>
          )}
          {resets.length > 0 && (
            <label className="field">
              <span>Which part it split</span>
              <select
                value={position}
                onChange={(e) => {
                  setPosition(Number(e.target.value));
                  setChosen({});
                }}
              >
                {[...resets, null].map((_, index) => (
                  <option key={index} value={index}>
                    {names(index)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <fieldset className="choices">
            <legend>What happened</legend>
            <label>
              <input type="radio" name={`${id}-what`} checked={draft.what === 'trusted'} onChange={() => set({ what: 'trusted' })} /> It
              was set from a source that can be trusted
            </label>
            <label>
              <input
                type="radio"
                name={`${id}-what`}
                checked={draft.what === 'unchecked'}
                onChange={() => set({ what: 'unchecked' })}
              />{' '}
              It was set or restarted, and not checked
            </label>
          </fieldset>
        </>
      )}

      <label className="field">
        <span>When it happened, in true time</span>
        <select
          autoFocus={editing}
          disabled={!can.when || openEnded}
          value={draft.whenKind}
          onChange={(e) => set({ whenKind: e.target.value as ResetDraft['whenKind'] })}
        >
          <option value="unknown">Not known</option>
          <option value="exactly">Exactly</option>
          <option value="between">Between two times</option>
        </select>
      </label>
      {several('when')}
      {openEnded && <p className="hint">Only one end of it is stated. Change it in the list of statements.</p>}
      {draft.whenKind !== 'unknown' && moment('from', draft.whenKind === 'exactly' ? 'At' : 'From', 'when')}
      {draft.whenKind === 'between' && moment('to', 'Until', 'when')}

      {moment('showed', 'Just before, it showed (leave the time blank if not known)', 'showed')}
      {several('showed')}
      {moment('setTo', 'It was set to (leave the time blank if not known)', 'setTo')}
      {several('setTo')}

      {editing && (
        <label className="check">
          <input
            type="checkbox"
            disabled={!can.within}
            checked={draft.what === 'trusted'}
            onChange={(e) => set({ what: e.target.checked ? 'trusted' : 'unchecked' })}
          />{' '}
          It was set from a source that can be trusted
        </label>
      )}
      {draft.what === 'trusted' && (
        <label className="field short">
          <span>Right afterwards to within (minutes)</span>
          <input
            inputMode="numeric"
            disabled={!can.within}
            value={draft.within}
            {...invalid('within')}
            onChange={(e) => set({ within: e.target.value })}
          />
        </label>
      )}
      {message('within')}
      {several('within')}

      {!editing && (
        <>
          <label className="check">
            <input type="checkbox" checked={draft.drifts} onChange={(e) => set({ drifts: e.target.checked })} /> It drifts after this
          </label>
          {draft.drifts && (
            <div className="row fields">
              <label className="field short">
                <span>By at most (seconds)</span>
                <input inputMode="numeric" value={draft.seconds} {...invalid('seconds')} onChange={(e) => set({ seconds: e.target.value })} />
              </label>
              <label className="field short">
                <span>In each</span>
                <select value={draft.per} onChange={(e) => set({ per: e.target.value as DriftRate['per'] })}>
                  {DRIFT_PERIODS.map((per) => (
                    <option key={per}>{per}</option>
                  ))}
                </select>
              </label>
              {message('seconds')}
            </div>
          )}
        </>
      )}

      <label className="field">
        <span>Why (optional)</span>
        <input value={draft.reason} maxLength={300} onChange={(e) => set({ reason: e.target.value })} />
      </label>

      <div className="preview" data-testid="reset-preview">
        <p>
          <strong>This says:</strong> {restate(read.facts, clock.name).join(' ')}
        </p>
      </div>

      {pending.length > 0 && (
        <fieldset className="sides">
          <legend>Which side of the reset is each of these?</legend>
          <p className="hint">One is filled in only where other evidence settles it. What is left “not sure” is kept but not in use.</p>
          {pending.map((s) => (
            <div key={s.id} role="radiogroup" aria-label={`Side of ${s.id}`} className="side">
              <span className="grow">
                <Id id={s.id} /> {s.description}
              </span>
              {SIDES.map(([value, label]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name={`${id}-side-${s.id}`}
                    checked={(sides[s.id] ?? 'unsure') === value}
                    onChange={() => setChosen({ ...chosen, [s.id]: value })}
                  />{' '}
                  {label}
                </label>
              ))}
            </div>
          ))}
        </fieldset>
      )}
      </div>

      <div className="foot">
      {(problem || failing) && (
        <p className="error" role="alert">
          {problem ?? `Check: ${failing}.`}
        </p>
      )}
      <p className="row">
        <button className="primary">{editing ? 'Save changes' : 'Save the reset'}</button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </p>
      </div>
    </form>
  );
}

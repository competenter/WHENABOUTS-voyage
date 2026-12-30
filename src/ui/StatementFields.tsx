import { useId, useState, type ReactNode } from 'react';
import {
  describeRelation,
  displayAt,
  epochName,
  formatTime,
  nodeNames,
  normalForm,
  relationError,
  type Network,
  type RelationKind,
} from '../engine';
import {
  GROUPS,
  groupOf,
  isClockKind,
  kindIn,
  relationFrom,
  targetFirst,
  withKind,
  type Draft,
  type DraftErrors,
  type Field,
} from '../interaction/statementDraft';
import { getApp } from './appStore';
import { focusSoon } from './focus';
import { clockBounds } from './format';
import { Said, useOneDay } from './Said';
import { goToClocks } from './viewStore';

/** The names of the blanks at fault, for a summary beside the button. */
export function fieldNames({ kind }: Draft, errors: DraftErrors): string | null {
  const reading = kind === 'reading' || kind === 'calibration';
  const alone = kind === 'reading' || kind === 'at' || kind === 'within';
  const labels: Record<Field, string> = {
    a: alone ? 'Event' : targetFirst(kind) ? 'Second event' : 'First event',
    b: targetFirst(kind) ? 'First event' : 'Second event',
    x: kind === 'exactly' ? 'Minutes' : 'At least',
    y: 'At most',
    day: reading ? 'Shown day' : kind === 'offset' ? 'True day' : 'Day',
    clock: reading ? 'Shown time' : kind === 'offset' ? 'True time' : 'Time',
    clockId: 'Clock',
    epoch: 'Part of its history',
    when: 'This was so',
    slack: 'Give or take',
    under: 'Under',
    over: 'Over',
    lo: 'Minutes',
    hi: 'And minutes',
    fromDay: 'From day',
    fromClock: 'From time',
    toDay: 'To day',
    toClock: 'To time',
  };
  return (Object.keys(errors) as Field[]).map((field) => labels[field]).join(', ') || null;
}

type TextKey = 'x' | 'y' | 'day' | 'clock' | 'slack' | 'under' | 'over' | 'lo' | 'hi' | 'fromDay' | 'fromClock' | 'toDay' | 'toClock';
type ListKey = 'a' | 'b' | 'clockId' | 'epoch';

const NEW = '@new';
const DIRECTIONS: [string, string][] = [
  ['fast', 'fast'],
  ['slow', 'slow'],
];

interface Props {
  draft: Draft;
  network: Network;
  /** The statement being edited, which is not compared with itself. */
  editing?: string;
  /** Shown against their blanks once the user has tried to save. */
  errors: DraftErrors;
  onDraft: (draft: Draft) => void;
}

export function StatementFields({ draft, network, editing, errors, onDraft }: Props) {
  const { events, clocks, statements } = network;
  const { kind } = draft;
  const id = useId();
  const [swapped, setSwapped] = useState(false);
  const [naming, setNaming] = useState<ListKey | null>(null);
  const [days, setDays] = useState(false);
  const usual = useOneDay() && [draft.day, draft.fromDay, draft.toDay].every((d) => d === '1');
  const withDays = days || !usual;
  const set = (key: keyof Draft) => (value: string) => onDraft({ ...draft, [key]: value });
  const group = groupOf(kind);

  const change = (next: RelationKind) => {
    const changed = withKind(draft, next);
    const first = (d: Draft) => (targetFirst(d.kind) ? d.b : d.a);
    setSwapped(groupOf(next) === 0 && first(changed) !== first(draft) && draft.a !== '' && draft.b !== '');
    setNaming(null);
    onDraft(changed);
  };

  const invalid = (field: Field) => (errors[field] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${field}` } : {});
  const message = (field: Field) =>
    errors[field] && (
      <span className="field-error" id={`${id}-${field}`}>
        {errors[field]}
      </span>
    );

  const list = (label: string, key: ListKey, items: { id: string; name: string }[], fresh?: string) =>
    naming === key ? (
      <NewName
        label={label === 'Clock' ? 'Name of the new clock' : 'Name of the new event'}
        add={(name) => {
          const before = getApp();
          const problem = label === 'Clock' ? before.addClock(name) : before.addEvent(name);
          if (problem) return problem;
          const { network: now } = getApp();
          const added = (label === 'Clock' ? now.clocks : now.events).at(-1)!.id;
          setNaming(null);
          onDraft({ ...draft, [key]: added, ...(key === 'clockId' && { epoch: '' }) });
          focusSoon(`[data-list="${key}"]`);
          return null;
        }}
        onCancel={() => {
          setNaming(null);
          focusSoon(`[data-list="${key}"]`);
        }}
      />
    ) : (
      <div className="field">
        <select
          aria-label={label}
          data-list={key}
          {...invalid(key)}
          value={items.some((e) => e.id === draft[key]) ? draft[key] : ''}
          onChange={(e) => {
            if (e.target.value === NEW) return setNaming(key);
            setSwapped(false);
            // A part of one clock's history means nothing for another.
            if (key === 'clockId') onDraft({ ...draft, clockId: e.target.value, epoch: '' });
            else set(key)(e.target.value);
          }}
        >
          <option value="">{label === 'Clock' ? 'which clock?' : label === 'Part of its history' ? 'which part?' : 'which event?'}</option>
          {items.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
          {fresh && <option value={NEW}>{fresh}</option>}
        </select>
        {message(key)}
      </div>
    );
  const event = (label: string, key: 'a' | 'b') => list(label, key, events, 'New event…');

  const choice = (label: string, key: 'precision' | 'range' | 'loWay' | 'hiWay' | 'when', options: [string, string][], size = 'half') => (
    <div className={`field ${size}`}>
      <select aria-label={label} {...(key === 'when' ? invalid(key) : {})} value={draft[key]} onChange={(e) => set(key)(e.target.value)}>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      {key === 'when' && message(key)}
    </div>
  );

  // A text box, not type="number": a number input reports unreadable text as
  // empty, which would silently mean "no limit".
  const box = (label: string, key: TextKey, numeric = true, hint?: string) => (
    <div className="field short">
      <input
        aria-label={label}
        {...invalid(key)}
        inputMode={numeric ? 'numeric' : 'text'}
        placeholder={hint}
        value={draft[key]}
        onChange={(e) => set(key)(e.target.value)}
      />
      {message(key)}
    </div>
  );
  const word = (text: string) => <span className="word">{text}</span>;
  const time = (lead: string, day: 'day' | 'fromDay' | 'toDay', clock: 'clock' | 'fromClock' | 'toClock', hint = 'HH:MM') => (
    <>
      {withDays && word('Day')}
      {withDays && box(`${lead} day`.trim().replace(/^./, (c) => c.toUpperCase()), day)}
      {box(`${lead} time`.trim().replace(/^./, (c) => c.toUpperCase()), clock, false, hint)}
    </>
  );

  const relation = relationFrom(draft);
  const names = nodeNames(network);
  const name = (node: string) => names.get(node);
  const clock = clocks.find((c) => c.id === draft.clockId);
  const resets = clock?.resets ?? [];
  const chosen =
    kind === 'at' || kind === 'within' || kind === 'reading'
      ? name(draft.a) !== undefined
      : isClockKind(kind) || (name(draft.a) !== undefined && name(draft.b) !== undefined);
  const placed = resets.length === 0 || draft.epoch !== '';
  const complete = chosen && (!isClockKind(kind) || (clock && placed)) && !relationError(relation);

  /** Whether another part of the clock already has a reading of this moment, which would join the two. */
  const readElsewhere = () => {
    if (!clock || resets.length === 0 || relation.kind !== 'reading' || relation.epoch === null) return false;
    const own = displayAt(clock, relation);
    return statements.some(({ id: other, enabled, relation: r }) => {
      if (other === editing || !enabled || r.kind !== 'reading' || r.epoch === null) return false;
      if (r.clock !== relation.clock || r.event !== relation.event || r.epoch === relation.epoch) return false;
      // The two sides of one reset are meant to be read at the same moment.
      return !own || displayAt(clock, r)?.reset.id !== own.reset.id;
    });
  };

  const parts = clock
    ? [
        ...[null, ...resets].map((reset, index) => ({
          id: reset?.id ?? 'first',
          name: epochName(clock, index, (node) => name(node) ?? node),
        })),
        { id: 'unknown', name: 'Not sure' },
      ]
    : [];

  /** What the statement means, worked through, where a sign mistake would show. */
  const worked = () => {
    if (relation.kind === 'reading') {
      const { shown, early, late } = relation;
      return early === 0 && late === 0
        ? null
        : `Covers ${formatTime(shown - early)} to ${formatTime(shown + late)} on the clock.`;
    }
    if (relation.kind !== 'offset' || typeof relation.at === 'string') return null;
    // An error said of one part says nothing about what another part's readings mean.
    if (resets.length > 0 && relation.at === undefined) return null;
    if (relation.at !== undefined) {
      const { at } = relation;
      const showed = { min: relation.min === null ? null : at + relation.min, max: relation.max === null ? null : at + relation.max };
      return `So when the true time was ${formatTime(at)}, ${clock!.name} showed ${clockBounds(showed)}.`;
    }
    const read = statements.find((s) => s.relation.kind === 'reading' && s.relation.clock === relation.clock)?.relation;
    const shown = read?.kind === 'reading' ? read.shown : 720;
    const { min, max } = normalForm(relation);
    const truth = { min: min === null ? null : shown + min, max: max === null ? null : shown + max };
    return `So when ${clock!.name} reads ${formatTime(shown)}, the true time is ${clockBounds(truth)}.`;
  };

  const showed = (
    <>
      {word('showed')}
      {time('Shown', 'day', 'clock')}
      {choice('How exactly it was read', 'precision', [
        ['minute', 'read to the minute'],
        ['exact', 'read exactly'],
        ['about', 'give or take'],
        ...(draft.precision === 'custom' ? ([['custom', 'as imported']] as [string, string][]) : []),
      ])}
      {draft.precision === 'about' && (
        <>
          {box('Give or take, minutes', 'slack')}
          {word('min')}
        </>
      )}
      {draft.precision === 'custom' && (
        <>
          {box('Under, minutes', 'under')}
          {word('min under,')}
          {box('Over, minutes', 'over')}
          {word('min over')}
        </>
      )}
    </>
  );

  const sentence = (): ReactNode => {
    switch (kind) {
      case 'before':
      case 'after':
        return (
          <>
            {event('First event', 'a')}
            {word(`was ${kind}`)}
            {event('Second event', 'b')}
          </>
        );
      case 'exactly':
        return (
          <>
            {event('First event', 'b')}
            {word('was exactly')}
            {box('Minutes', 'x')}
            {word('min after')}
            {event('Second event', 'a')}
          </>
        );
      case 'between':
      case 'difference': {
        const hint = kind === 'difference' ? 'no limit' : undefined;
        return (
          <>
            {event('First event', 'b')}
            {word(kind === 'between' ? 'was between' : 'was somewhere from')}
            {box('At least, minutes', 'x', kind === 'between', hint)}
            {word(kind === 'between' ? 'and' : 'to')}
            {box('At most, minutes', 'y', kind === 'between', hint)}
            {word('min after')}
            {event('Second event', 'a')}
          </>
        );
      }
      case 'at':
        return (
          <>
            {event('Event', 'a')}
            {word('was at')}
            {time('', 'day', 'clock')}
          </>
        );
      case 'within':
        return (
          <>
            {event('Event', 'a')}
            {word('was between')}
            {time('From', 'fromDay', 'fromClock', 'no limit')}
            {word('and')}
            {time('To', 'toDay', 'toClock', 'no limit')}
          </>
        );
      case 'reading':
        return (
          <>
            {list('Clock', 'clockId', clocks, 'New clock…')}
            {resets.length > 0 && list('Part of its history', 'epoch', parts)}
            {showed}
            {word('for')}
            {event('Event', 'a')}
          </>
        );
      case 'calibration':
        return (
          <>
            {list('Clock', 'clockId', clocks, 'New clock…')}
            {resets.length > 0 && list('Part of its history', 'epoch', parts)}
            {showed}
            {word('when it was really')}
            {time('From', 'fromDay', 'fromClock')}
            {word('to')}
            {time('To', 'toDay', 'toClock')}
          </>
        );
      case 'offset':
        return (
          <>
            {list('Clock', 'clockId', clocks, 'New clock…')}
            {resets.length > 0 && list('Part of its history', 'epoch', parts)}
            {word('was')}
            {choice('How far out', 'range', [
              ['between', 'between'],
              ['atLeast', 'at least'],
              ['atMost', 'at most'],
            ])}
            {box('Minutes', 'lo')}
            {word('min')}
            {choice('Fast or slow', 'loWay', DIRECTIONS, 'short')}
            {draft.range === 'between' && (
              <>
                {word('and')}
                {box('And minutes', 'hi')}
                {word('min')}
                {choice('And fast or slow', 'hiWay', DIRECTIONS, 'short')}
              </>
            )}
            {(clock?.drift || resets.length > 0 || draft.when !== 'always') &&
              choice(
                'This was so',
                'when',
                [
                  ['always', resets.length > 0 ? 'through that whole part' : 'the whole time'],
                  ['moment', 'at one moment'],
                  ...(resets.length > 0
                    ? ([
                        ['start', 'at the reset that began it'],
                        ['end', 'at the reset that ended it'],
                      ] as [string, string][])
                    : []),
                ],
                '',
              )}
            {draft.when === 'moment' && time('True', 'day', 'clock')}
          </>
        );
    }
  };

  const reading = kind === 'reading' || kind === 'calibration';
  const timed = kind === 'at' || kind === 'within' || reading || (kind === 'offset' && draft.when === 'moment');

  return (
    <>
      <div>
        <h3 id={`${id}-about`}>What does it tell you about?</h3>
        <div className="about" role="group" aria-labelledby={`${id}-about`}>
          {GROUPS.map((g, i) => (
            <button key={g.name} type="button" aria-pressed={i === group} onClick={() => i !== group && change(kindIn(i, draft))}>
              {g.name}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="field">
          <span>{group === 0 ? 'How are they related?' : 'What do you know about it?'}</span>
          <select data-kind value={kind} onChange={(e) => change(e.target.value as RelationKind)}>
            {GROUPS[group]!.kinds.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="sentence" role="group" aria-label="Fill in the blanks">
          {sentence()}
        </div>
        {timed && !withDays && (
          <button type="button" className="link" onClick={() => setDays(true)}>
            Another day
          </button>
        )}
      </div>
      <div className="notes">
        {isClockKind(kind) && clocks.length === 0 && (
          <p className="hint">
            No clocks yet. Choose “New clock…” to name one, or{' '}
            <button type="button" className="link" onClick={goToClocks}>
              go to the Clocks list
            </button>
            .
          </p>
        )}
        {kind === 'difference' && <p className="hint">Leave either end empty for no limit. Use a minus sign for before.</p>}
        {reading && (
          <p className="hint">Give the time the clock itself showed. A fast clock can already be on the next day.</p>
        )}
        {kind === 'calibration' && (
          <p className="hint">If your reference also hides seconds, give that minute and the next.</p>
        )}
        {kind === 'offset' && resets.length === 0 && (
          <p className="hint">If the clock was reset, record the reset in the Clocks list.</p>
        )}
        {draft.epoch === 'unknown' && isClockKind(kind) && resets.length > 0 && (
          <p className="hint">It will be kept, but not in use until you say which side of the reset it was.</p>
        )}
        {complete && readElsewhere() && (
          <p className="warning">
            {clock!.name} already has a reading of this event in another part of its history. Both are taken as one moment,
            which ties the two parts together. Check which side of the reset each was.
          </p>
        )}
        {kind === 'offset' && clock?.drift && draft.when === 'always' && (
          <p className="hint">
            {clock.name} drifts, so “the whole time” means its error never leaves this range. If it was only seen to be
            out once, choose “at one moment”.
          </p>
        )}
        {swapped && <p className="hint">The two events swapped places, so it still means the same.</p>}
        {(kind === 'before' || kind === 'after') && (
          <p className="hint">
            Times are whole minutes, so this means at least 1 minute apart. Two things in the same minute cannot be put in
            order.
          </p>
        )}
      </div>
      <div className="taken">
        <p className="hint">Whenabouts will take this to mean</p>
        {complete ? (
          <strong data-testid="preview">
            <Said>{describeRelation(relation, (node) => name(node) ?? node)}</Said>
          </strong>
        ) : (
          <p className="hint">Fill in the rest to see.</p>
        )}
        {complete && worked() && (
          <p className="hint" data-testid="worked">
            <Said>{worked()!}</Said>
          </p>
        )}
      </div>
    </>
  );
}

function NewName({ label, add, onCancel }: { label: string; add: (name: string) => string | null; onCancel: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const save = () => setError(add(text));
  return (
    <div className="new-event">
      <div>
        <input
          autoFocus
          aria-label={label}
          placeholder={label}
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? id : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Enter') save();
            else onCancel();
          }}
        />
        <button type="button" onClick={save}>
          Add it
        </button>
        <button type="button" className="icon quiet" aria-label="Choose from the list instead" onClick={onCancel}>
          ×
        </button>
      </div>
      {error && (
        <span className="field-error" id={id} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

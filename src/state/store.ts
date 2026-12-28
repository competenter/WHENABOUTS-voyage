import { createStore } from 'zustand/vanilla';
import {
  describeRate,
  describeRelation,
  epochError,
  epochName,
  epochsOf,
  nextId,
  rateError,
  relationClock,
  relationError,
  relationEvents,
  solve,
  tighten,
  withEnabled,
  type DriftRate,
  type EventId,
  type Network,
  type Relation,
  type ResetId,
  type Solution,
  type Statement,
} from '../engine';
import { addReset, changeReset, removeReset, type ResetChanges, type ResetPlan, type Used } from '../interaction/resets';
import { isGenerated, namesIn, renameClockIn, renameIn } from '../interaction/wording';
import { LIMITS, parseJson, resetSizeProblem, serialise } from '../persistence/schema';
import { KEY, load, REJECTED_KEY, save, type KeyValue } from '../persistence/storage';
import { emptyHistory, record, stepBack, stepForward, type History } from './history';

export interface Change {
  kind: 'change' | 'undo' | 'redo';
  label: string;
}

export interface AppState {
  network: Network;
  solution: Solution;
  warning: string | null;
  /** Saved data that could not be read at some point, kept so it can be downloaded. */
  backup: string | null;
  /**
   * Another tab has saved something else since this one last read or wrote.
   * Nothing is changed or saved here until the user picks a version.
   */
  stale: boolean;
  history: History;
  /** Goes up on every change, including undo, so stale UI state can be told apart. */
  revision: number;
  lastChange: Change | null;
  /** The solution just before the last change, undo or redo. */
  before: Solution | null;
  /** The add and update actions return an error message, or null on success. */
  addEvent: (name: string) => string | null;
  renameEvent: (id: string, name: string) => string | null;
  /** Refused for an event at which a clock was reset. */
  removeEvent: (id: string) => string | null;
  addClock: (name: string) => string | null;
  renameClock: (id: string, name: string) => string | null;
  /** How much the clock may drift, or null for one constant error. After a reset, from that reset on. */
  setDrift: (id: string, rate: DriftRate | null, reset?: ResetId) => string | null;
  /** The event is one there already, or the name of a new one. All of it is one step to undo. */
  addReset: (clockId: string, event: { id: EventId } | { name: string }, plan: ResetPlan) => string | null;
  changeReset: (clockId: string, reset: ResetId, changes: ResetChanges) => string | null;
  removeReset: (clockId: string, reset: ResetId) => string | null;
  /** Moves a statement about a clock to the part a reset began, to the first part, or (null) to neither. */
  placeStatement: (id: string, reset: ResetId | null | undefined) => string | null;
  /** Deletes the clock and everything said about it, in one step. */
  removeClock: (id: string) => void;
  addStatement: (relation: Relation, description: string) => string | null;
  updateStatement: (id: string, relation: Relation, description: string) => string | null;
  setEnabled: (id: string, enabled: boolean) => void;
  removeStatement: (id: string) => void;
  /** False if the change was refused because this tab is out of date. */
  replaceNetwork: (network: Network, label?: string) => boolean;
  /** Look at storage again; called when another tab writes to it. */
  checkStorage: () => void;
  /** Take the other tab's version. Undo history starts again, so undo cannot put the old one back. */
  loadNewer: () => void;
  /** Overwrite the other tab's version with this one. */
  keepMine: () => void;
  undo: () => void;
  redo: () => void;
}

const andStatements = (count: number) =>
  count === 0 ? '' : ` and ${count} ${count === 1 ? 'statement' : 'statements'}`;

export const STALE ='This case changed in another tab. Choose which version to keep, then try again.';

function taken(
  items: readonly { id: string; name: string }[],
  name: string,
  except: string | undefined,
  kind: 'event' | 'clock',
): string | null {
  if (!name) return `Give the ${kind} a name.`;
  if (name.length > LIMITS.name) return `Keep names to ${LIMITS.name} characters.`;
  const same = name.toLowerCase();
  return items.some((e) => e.id !== except && e.name.trim().toLowerCase() === same)
    ? `There is already ${kind === 'event' ? 'an event' : 'a clock'} called “${name}”. Give this one a different name.`
    : null;
}

/** Why this name cannot be used. `except` is the event being renamed. */
export const nameProblem = ({ events }: Network, name: string, except?: string) => taken(events, name, except, 'event');
export const clockNameProblem = ({ clocks }: Network, name: string, except?: string) => taken(clocks, name, except, 'clock');

export function statementProblem(network: Network, relation: Relation): string | null {
  const problem = relationError(relation);
  if (problem) return problem;
  const ids = new Set(network.events.map((e) => e.id));
  if (!relationEvents(relation).every((e) => ids.has(e))) return 'Choose the events first.';
  const named = relationClock(relation);
  if (named === null) return null;
  const clock = network.clocks.find((c) => c.id === named);
  return clock ? epochError(clock, relation) : 'Choose the clock first.';
}

const isWhole = (x: number | null) => x === null || Number.isInteger(x);

/** Why a reset cannot be saved as given, or null. */
function factsProblem({ when, showed, setTo, within, reason }: ResetChanges): string | null {
  if (when && !(Number.isInteger(when.min) && Number.isInteger(when.max))) return 'Times must be whole minutes within range.';
  if (when && when.min > when.max) return 'The reset cannot end before it starts.';
  if (![showed ?? null, setTo ?? null].every(isWhole)) return 'Times must be whole minutes within range.';
  if (within != null && !(Number.isInteger(within) && within >= 0)) return 'Say how close it was, in whole minutes of 0 or more.';
  return (reason?.trim().length ?? 0) > LIMITS.description ? `Keep the reason to ${LIMITS.description} characters.` : null;
}

/** The first new or changed statement that could not be saved, as a message. */
function savingProblem(before: Network, after: Network): string | null {
  if (after.statements.length > LIMITS.statements) return `Statement limit of ${LIMITS.statements} reached.`;
  const old = new Set(before.statements);
  for (const s of after.statements) {
    const problem = !old.has(s) && statementProblem(after, s.relation);
    if (problem) return problem;
  }
  return resetSizeProblem(after);
}

/**
 * The statement as it would be saved. Wording the application generated follows
 * the new relation; wording the user typed is left exactly as it is. An edited
 * statement belongs to the user, so a later drag cannot silently replace it.
 */
export function editedStatement(network: Network, old: Statement, relation: Relation, description: string): Statement {
  const name = namesIn(network);
  const changed = JSON.stringify(relation) !== JSON.stringify(old.relation);
  const wording = description.trim();
  const generate = !wording || (changed && wording === old.description && isGenerated(old, name));
  if (!generate && !changed && wording === old.description) return old;
  const { typed: _, ...rest } = old;
  return {
    ...rest,
    relation,
    description: (generate ? describeRelation(relation, name) : wording).slice(0, LIMITS.description),
    origin: 'user',
    ...(!generate && { typed: true as const }),
  };
}

export function createAppStore(storage: KeyValue) {
  const read = (key = KEY) => {
    try {
      return storage.getItem(key);
    } catch {
      return undefined;
    }
  };
  const initial = load(storage);
  // The saved text as this tab last saw it.
  let seen = read();

  return createStore<AppState>()((set, get) => {
    /** Compare and swap: has storage moved on from what this tab last saw? */
    const outOfDate = () => {
      const now = read();
      let moved = now !== undefined && now !== seen;
      if (moved && typeof now === 'string') {
        const other = parseJson(now);
        if (other.ok && serialise(other.network) === serialise(get().network)) {
          seen = now;
          moved = false;
        }
      }
      if (moved !== get().stale) set({ stale: moved });
      return moved;
    };
    const write = (network: Network) => {
      const problem = save(storage, network);
      if (!problem) seen = serialise(network);
      return problem ?? initial.warning;
    };
    const show = (network: Network, history: History, lastChange: Change, solution: Solution = solve(network)) => {
      set({ network, solution, before: get().solution, history, lastChange, revision: get().revision + 1, warning: write(network) });
    };
    const commit = (network: Network, label: string, solution?: Solution) => {
      if (outOfDate()) return false;
      const previous = get().network;
      if (serialise(previous) === serialise(network)) return true;
      show(network, record(get().history, previous, label), { kind: 'change', label }, solution);
      return true;
    };
    // Ids stay retired while undo or redo can still bring their owner back.
    const everUsed = <T,>(of: (network: Network) => T[]) => {
      const { network, history } = get();
      return [network, ...[...history.past, ...history.future].map((entry) => entry.network)].flatMap(of);
    };
    const used = (): Used => ({
      statements: everUsed((n) => n.statements),
      resets: everUsed((n) => n.clocks.flatMap((c) => c.resets ?? [])),
    });
    /** A clock and one of its resets, with the name of the event it happened at. */
    const resetOf = (clockId: string, resetId: ResetId) => {
      const { network } = get();
      const clock = network.clocks.find((c) => c.id === clockId);
      const reset = clock?.resets?.find((r) => r.id === resetId);
      return clock && reset ? { network, clock, at: namesIn(network)(reset.event) } : null;
    };

    return {
      network: initial.network,
      solution: solve(initial.network),
      warning: initial.warning,
      backup: read(REJECTED_KEY) ?? null,
      stale: false,
      history: emptyHistory,
      revision: 0,
      lastChange: null,
      before: null,

      addEvent(name) {
        if (outOfDate()) return STALE;
        const { network } = get();
        const trimmed = name.trim();
        const problem = nameProblem(network, trimmed);
        if (problem) return problem;
        if (network.events.length >= LIMITS.events) return `Event limit of ${LIMITS.events} reached.`;
        const event = { id: nextId('e', everUsed((n) => n.events)), name: trimmed };
        commit({ ...network, events: [...network.events, event] }, `add event “${trimmed}”`);
        return null;
      },

      renameEvent(id, name) {
        if (outOfDate()) return STALE;
        const { network, solution } = get();
        const event = network.events.find((e) => e.id === id);
        if (!event) return 'That event no longer exists.';
        const trimmed = name.trim();
        if (trimmed === event.name) return null;
        const problem = nameProblem(network, trimmed, id);
        if (problem) return problem;
        // Names play no part in the maths, so the solution stands.
        commit(renameIn(network, id, trimmed), `rename “${event.name}” to “${trimmed}”`, solution);
        return null;
      },

      removeEvent(id) {
        const { network } = get();
        const reset = network.clocks.find((c) => c.resets?.some((r) => r.event === id));
        if (reset) return `“${reset.name}” was reset at this event. Remove that reset first.`;
        const statements = network.statements.filter((s) => !relationEvents(s.relation).includes(id));
        const along = andStatements(network.statements.length - statements.length);
        commit(
          { ...network, events: network.events.filter((e) => e.id !== id), statements },
          `delete event “${namesIn(network)(id)}”${along}`,
        );
        return null;
      },

      addClock(name) {
        if (outOfDate()) return STALE;
        const { network } = get();
        const trimmed = name.trim();
        const problem = clockNameProblem(network, trimmed);
        if (problem) return problem;
        if (network.clocks.length >= LIMITS.clocks) return `Clock limit of ${LIMITS.clocks} reached.`;
        const clock = { id: nextId('c', everUsed((n) => n.clocks)), name: trimmed };
        commit({ ...network, clocks: [...network.clocks, clock] }, `add clock “${trimmed}”`);
        return null;
      },

      renameClock(id, name) {
        if (outOfDate()) return STALE;
        const { network, solution } = get();
        const clock = network.clocks.find((c) => c.id === id);
        if (!clock) return 'That clock no longer exists.';
        const trimmed = name.trim();
        if (trimmed === clock.name) return null;
        const problem = clockNameProblem(network, trimmed, id);
        if (problem) return problem;
        commit(renameClockIn(network, id, trimmed), `rename “${clock.name}” to “${trimmed}”`, solution);
        return null;
      },

      setDrift(id, rate, reset) {
        if (outOfDate()) return STALE;
        const { network } = get();
        const clock = network.clocks.find((c) => c.id === id);
        if (!clock) return 'That clock no longer exists.';
        const part = reset === undefined ? 0 : epochsOf(clock).findIndex((e) => e.begin?.id === reset);
        if (part < 0) return 'That reset no longer exists.';
        const problem = rate && rateError(rate);
        if (problem) return problem;
        // Keys stay in the order a saved file is read back in, so the two compare equal.
        const drift = rate && { seconds: rate.seconds, per: rate.per };
        const { drift: _, resets, ...named } = clock;
        // The first part's rate is the clock's own. Each later one is on the reset that began it.
        const next =
          reset === undefined
            ? { ...named, ...(drift && { drift }), ...(resets && { resets }) }
            : {
                ...clock,
                resets: resets!.map((r) =>
                  r.id !== reset
                    ? r
                    : { id: r.id, event: r.event, ...(drift && { drift }), ...(r.reason !== undefined && { reason: r.reason }) },
                ),
              };
        const name = epochName(clock, part, namesIn(network));
        commit(
          { ...network, clocks: network.clocks.map((c) => (c === clock ? next : c)) },
          rate ? `let “${name}” drift ${describeRate(rate)}` : `treat “${name}” as out by a constant amount`,
        );
        return null;
      },

      addReset(clockId, event, plan) {
        if (outOfDate()) return STALE;
        const { network } = get();
        const clock = network.clocks.find((c) => c.id === clockId);
        if (!clock) return 'That clock no longer exists.';
        const resets = clock.resets ?? [];
        if (!(Number.isInteger(plan.position) && plan.position >= 0 && plan.position <= resets.length)) return 'Choose which part it splits.';
        const problem = factsProblem(plan) ?? (plan.drift && rateError(plan.drift));
        if (problem) return problem;
        let base = network;
        let eventId: EventId;
        if ('name' in event) {
          const name = event.name.trim();
          const unnamed = nameProblem(network, name);
          if (unnamed) return unnamed;
          if (network.events.length >= LIMITS.events) return `Event limit of ${LIMITS.events} reached.`;
          eventId = nextId('e', everUsed((n) => n.events));
          base = { ...network, events: [...network.events, { id: eventId, name }] };
        } else {
          eventId = event.id;
          if (!network.events.some((e) => e.id === eventId)) return 'Choose the event.';
          if (resets.some((r) => r.event === eventId)) return `“${clock.name}” is already reset at that event.`;
        }
        const next = addReset(base, clockId, eventId, plan, used());
        const unsaved = savingProblem(base, next);
        if (unsaved) return unsaved;
        commit(next, `reset “${clock.name}” at “${namesIn(base)(eventId)}”`);
        return null;
      },

      changeReset(clockId, reset, changes) {
        if (outOfDate()) return STALE;
        const found = resetOf(clockId, reset);
        if (!found) return 'That reset no longer exists.';
        const { network, clock, at } = found;
        const problem = factsProblem(changes);
        if (problem) return problem;
        const next = changeReset(network, clockId, reset, changes, used());
        const unsaved = savingProblem(network, next);
        if (unsaved) return unsaved;
        commit(next, `edit the reset of “${clock.name}” at “${at}”`);
        return null;
      },

      removeReset(clockId, reset) {
        if (outOfDate()) return STALE;
        const found = resetOf(clockId, reset);
        if (!found) return 'That reset no longer exists.';
        const { network, clock, at } = found;
        commit(removeReset(network, clockId, reset).network, `remove the reset of “${clock.name}” at “${at}”`);
        return null;
      },

      placeStatement(id, reset) {
        const old = get().network.statements.find((s) => s.id === id);
        if (!old || !('clock' in old.relation)) return 'That statement no longer exists.';
        const { epoch: _, ...rest } = old.relation;
        return get().updateStatement(id, reset === undefined ? rest : { ...rest, epoch: reset }, old.description);
      },

      removeClock(id) {
        const { network } = get();
        const clock = network.clocks.find((c) => c.id === id);
        if (!clock) return;
        const statements = network.statements.filter((s) => relationClock(s.relation) !== id);
        const along = andStatements(network.statements.length - statements.length);
        commit(
          { ...network, clocks: network.clocks.filter((c) => c !== clock), statements },
          `delete clock “${clock.name}”${along}`,
        );
      },

      addStatement(relation, description) {
        if (outOfDate()) return STALE;
        const { network, solution } = get();
        const problem = statementProblem(network, relation);
        if (problem) return problem;
        if (network.statements.length >= LIMITS.statements) return `Statement limit of ${LIMITS.statements} reached.`;
        const wording = description.trim();
        const statement: Statement = {
          id: nextId('s', everUsed((n) => n.statements)),
          description: (wording || describeRelation(relation, namesIn(network))).slice(0, LIMITS.description),
          relation,
          enabled: true,
          origin: 'user',
          ...(wording && { typed: true as const }),
        };
        const next = { ...network, statements: [...network.statements, statement] };
        const tooLarge = resetSizeProblem(next);
        if (tooLarge) return tooLarge;
        commit(next, `add ${statement.id}`, tighten(solution, statement) ?? solve(next));
        return null;
      },

      updateStatement(id, relation, description) {
        if (outOfDate()) return STALE;
        const { network } = get();
        const old = network.statements.find((s) => s.id === id);
        if (!old) return 'That statement no longer exists.';
        const problem = statementProblem(network, relation);
        if (problem) return problem;
        const next = editedStatement(network, old, relation, description);
        if (next !== old) {
          const after = { ...network, statements: network.statements.map((s) => (s === old ? next : s)) };
          const tooLarge = resetSizeProblem(after);
          if (tooLarge) return tooLarge;
          commit(after, `edit ${id}`);
        }
        return null;
      },

      setEnabled(id, enabled) {
        commit(withEnabled(get().network, id, enabled), `${enabled ? 'enable' : 'disable'} ${id}`);
      },

      removeStatement(id) {
        const { network } = get();
        commit({ ...network, statements: network.statements.filter((s) => s.id !== id) }, `delete ${id}`);
      },

      replaceNetwork(network, label = 'replace the case') {
        return commit(network, label);
      },

      checkStorage() {
        outOfDate();
      },

      loadNewer() {
        const now = read();
        if (now === undefined) return;
        let network: Network = { events: [], clocks: [], statements: [] };
        if (now !== null) {
          const other = parseJson(now);
          if (!other.ok) {
            set({ warning: `The newer version could not be read (${other.error}) This tab’s copy is unchanged.` });
            return;
          }
          network = other.network;
        }
        seen = now;
        set({
          network,
          solution: solve(network),
          history: emptyHistory,
          lastChange: { kind: 'change', label: 'load the version saved by another tab' },
          before: null,
          revision: get().revision + 1,
          stale: false,
          warning: null,
        });
      },

      keepMine() {
        const problem = write(get().network);
        set({ warning: problem, stale: false });
      },

      undo() {
        if (outOfDate()) return;
        const step = stepBack(get().history, get().network);
        if (step) show(step.network, step.history, { kind: 'undo', label: step.label });
      },

      redo() {
        if (outOfDate()) return;
        const step = stepForward(get().history, get().network);
        if (step) show(step.network, step.history, { kind: 'redo', label: step.label });
      },
    };
  });
}

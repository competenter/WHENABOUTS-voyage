import { clockNode, describeRelation, epochOf, formatTime, relationEvents } from '../engine';
import { changedTimes, changeText } from '../interaction/receipt';
import { namesIn } from '../interaction/wording';
import { replacesCase } from '../samples/scenarios';
import { useApp } from './appStore';
import { focusSoon } from './focus';
import { clockBounds } from './format';
import { Id, Said } from './Said';
import { goToContradiction, useView } from './viewStore';

/** The changes to possible times, in sentences. */
export function useEffects(): string[] {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const before = useApp((s) => s.before);
  const lastChange = useApp((s) => s.lastChange);
  if (!lastChange || replacesCase(lastChange.label)) return [];
  const name = namesIn(network);
  return changedTimes(network, before, solution).map((c) => changeText(c, name(c.eventId), clockBounds, formatTime));
}

export function Receipt() {
  const effects = useEffects();
  const touched = useView((v) => v.touched);
  const notice = useClash(touched);
  if (!notice && effects.length === 0) return null;

  return (
    <div className={notice ? 'receipt clash' : 'receipt'} data-testid="receipt">
      {notice}
      {!notice && effects.length <= 2 && (
        <p>
          <Said>{effects.join(' ')}</Said>
        </p>
      )}
      {!notice && effects.length > 2 && (
        <details>
          <summary>The possible times of {effects.length} events changed</summary>
          <ul>
            {effects.map((line) => (
              <li key={line}>
                <Said>{line}</Said>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Said of a statement that has just been saved, if it cannot be true with the others. */
function useClash(statementId: string | null) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const setEnabled = useApp((s) => s.setEnabled);
  const statement = network.statements.find((s) => s.id === statementId);
  if (!statement?.enabled) return null;

  const { id } = statement;
  const epoch = epochOf(statement.relation);
  const clash = epoch === null ? undefined : solution.clashes.find((c) => c.epoch === epoch);
  const found = solution.graph.breaks.find((b) => b.statementIds.includes(id) || b.conflict.statementIds.includes(id));
  const events = relationEvents(statement.relation);
  const stuck = solution.components.find((c) => c.conflict && events.some((e) => c.eventIds.includes(e)));
  const conflict = clash ? clash.conflicts[0] : (found?.conflict ?? stuck?.conflict);
  if (!conflict) return null;

  const name = namesIn(network);
  const blamed = clash ? clash.contested : conflict.statementIds;
  const involved = blamed.includes(id);
  const others = network.statements.filter((s) => s.id !== id && blamed.includes(s.id));
  const index = clash
    ? solution.clashes.indexOf(clash)
    : found
      ? solution.clashes.length + solution.graph.breaks.indexOf(found)
      : solution.clashes.length + solution.graph.breaks.length + solution.components.filter((c) => c.conflict).indexOf(stuck!);

  return (
    <>
      <p>
        <strong>
          {clash
            ? `${id} is saved, but the statements about ${name(clockNode(epoch!))} disagree, so none of them is in use${involved ? ':' : '.'}`
            : found
              ? `${id} is saved, but what is said about a reset no longer fits together, so some of it is not in use:`
              : !involved
                ? `${id} is saved, but its events are already caught in a contradiction:`
                : others.length === 0
                  ? `${id} is saved, but it cannot be true by itself.`
                  : `${id} is saved, but it cannot be true together with:`}
        </strong>
      </p>
      {others.length > 0 && (
        <ul>
          {others.map((s) => (
            <li key={s.id}>
              <Id id={s.id} look="clash" /> <Said>{describeRelation(s.relation, name)}</Said>
            </li>
          ))}
        </ul>
      )}
      <p className="row">
        <button type="button" onClick={() => goToContradiction(index)}>
          See the contradiction
        </button>
        <button
          type="button"
          onClick={() => {
            setEnabled(id, false);
            focusSoon(`#use-${id}`);
          }}
        >
          Switch off {id}
        </button>
      </p>
    </>
  );
}

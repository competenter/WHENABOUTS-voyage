import { useEffect, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import { solve, type Network, type Statement } from '../engine';
import { draftErrors, draftFrom, emptyDraft, relationFrom, type Draft } from '../interaction/statementDraft';
import { isGenerated, namesIn } from '../interaction/wording';
import { editedStatement, statementProblem } from '../state/store';
import { getApp, useApp } from './appStore';
import { contradictions } from './contradictions';
import { focusSoon } from './focus';
import { Icon } from './Icon';
import { fieldNames, StatementFields } from './StatementFields';
import { openDock, reveal, useView, type Writing } from './viewStore';

const BLANK: Writing = {
  of: null,
  draft: { ...emptyDraft, clock: '', fromClock: '', toClock: '' },
  description: '',
  tried: false,
  refused: null,
};

const open = (writing: Writing, focus: string) => reveal({ pane: 'evidence', tab: 'statements', writing }, focus);

/** Goes on with a new statement that was left half written, or starts one. */
export function writeStatement(draft?: Partial<Draft>) {
  const { writing } = useView.getState();
  open(writing && !writing.of && !draft ? writing : { ...BLANK, draft: { ...BLANK.draft, ...draft } }, '#told');
}

export const editStatement = (of: Statement) =>
  open({ ...BLANK, of, draft: draftFrom(of.relation), description: of.description }, '#add-statement [data-kind]');

/**
 * The statement being edited, as it is now. An editor belongs to one version of
 * it, so undo cannot bring back an editor and its unsaved input. A rename rewrites
 * only generated wording, and the editor stays with its statement.
 */
export const current = ({ statements }: Network, of: Statement) =>
  statements.find((s) => s.id === of.id && s.relation === of.relation && s.enabled === of.enabled && s.origin === of.origin);

/** Follows a statement being edited through a rename, and forgets it for good once it changes in any other way. */
export function useEditorFollows() {
  const network = useApp((s) => s.network);
  const writing = useView((v) => v.writing);
  useEffect(() => {
    if (!writing?.of) return;
    const { of, description } = writing;
    const now = current(network, of);
    if (now === of) return;
    const kept = description === of.description ? now?.description : description;
    useView.setState({ writing: now ? { ...writing, of: now, description: kept! } : null });
  }, [network, writing]);
}

export function Composer({ writing }: { writing: Writing }) {
  const network = useApp((s) => s.network);
  const consistent = useApp((s) => s.solution.consistent);
  const form = useRef<HTMLFormElement>(null);
  const { of: statement, draft, description, tried } = writing;
  const set = (change: Partial<Writing>) => useView.setState({ writing: { ...writing, ...change } });

  const relation = relationFrom(draft);
  const found = draftErrors(draft, network.events, network.clocks);
  const incomplete = Object.keys(found).length > 0;
  const problem = incomplete ? 'incomplete' : statementProblem(network, relation);
  const errors = tried ? found : {};
  const faults = fieldNames(draft, errors);
  const failure = writing.refused ?? (faults && `${statement ? 'Not saved' : 'Not added'}. Check: ${faults}.`);

  const effect = useMemo(() => {
    if (problem || !statement) return null;
    const next = editedStatement(network, statement, relation, description);
    if (next === statement) return null;
    const trial = { ...network, statements: network.statements.map((s) => (s === statement ? next : s)) };
    const solved = solve(trial);
    const ids = [...solved.components.flatMap((c) => c.conflict ?? []), ...solved.clashes.flatMap((c) => c.conflicts)].flatMap(
      (c) => c.statementIds,
    );
    const clash = [...new Set(ids)].sort().join(', ');
    if (consistent) return clash ? `Saving this creates a contradiction between ${clash}.` : null;
    return clash ? `After saving, ${clash} would still contradict each other.` : 'Saving this resolves the contradiction.';
  }, [network, consistent, statement, JSON.stringify(relation), description, problem]);

  const changed = statement && JSON.stringify(relation) !== JSON.stringify(statement.relation);
  const ownWords = statement && !isGenerated(statement, namesIn(network));
  const title = statement ? `Edit ${statement.id}` : 'Add a statement';

  const close = () => reveal({ writing: null }, statement ? `#edit-${statement.id}` : '#write');

  const submit = () => {
    if (incomplete) {
      // Move focus at once: a frame later it could take over another box mid-typing.
      flushSync(() => set({ tried: true, refused: null }));
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    const before = contradictions(getApp().solution);
    const app = getApp();
    const refused = statement ? app.updateStatement(statement.id, relation, description) : app.addStatement(relation, description);
    if (refused) return set({ refused });
    const id = statement?.id ?? getApp().network.statements.at(-1)!.id;
    useView.setState({ writing: null, touched: id });
    if (contradictions(getApp().solution) > before) {
      const { pane } = useView.getState();
      openDock({ kind: 'conflict', index: 0 });
      useView.setState({ pane });
    }
    focusSoon(statement ? `#edit-${id}` : '#write');
    requestAnimationFrame(() => document.getElementById(`statement-${id}`)?.scrollIntoView({ block: 'nearest' }));
  };

  return (
    <section aria-label={statement ? title : 'Add statement'}>
      <form
        ref={form}
        id="add-statement"
        className="composer"
        aria-label={title}
        noValidate
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          // A new statement is not yet kept anywhere else.
          if (statement || (description === '' && draft === BLANK.draft)) close();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="body">
          <div className="form-head">
            <h2>{title}</h2>
            <button type="button" className="icon quiet" aria-label="Close without saving" onClick={close}>
              <Icon name="close" />
            </button>
          </div>
          <label className="field">
            <span>What were you told?</span>
            <textarea
              id="told"
              className="words"
              rows={2}
              maxLength={300}
              placeholder="In their own words"
              value={description}
              onChange={(e) => set({ description: e.target.value.replace(/\n/g, ' ') })}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                form.current?.requestSubmit();
              }}
            />
          </label>
          <StatementFields
            key={statement?.id ?? 'new'}
            draft={draft}
            network={network}
            editing={statement?.id}
            errors={errors}
            onDraft={(next) => set({ draft: next, refused: null })}
          />
        </div>
        <div className="foot">
          {!problem && changed && ownWords && description === statement.description && (
            <p className="hint">Your wording is kept as written. Check that it still matches.</p>
          )}
          <div aria-live="polite">{effect && <p className="warning">{effect}</p>}</div>
          {failure && (
            <p className="error" role="alert">
              {failure} {statement && 'The saved statement has not changed.'}
            </p>
          )}
          <p className="row">
            <button className="primary">{statement ? 'Save changes' : 'Add statement'}</button>
            <button type="button" onClick={close}>
              Cancel
            </button>
          </p>
        </div>
      </form>
    </section>
  );
}

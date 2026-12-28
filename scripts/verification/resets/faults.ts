// Answers that are wrong on purpose, to show that the checks notice. Each gives
// the second solver a case that has been misread in one particular way.
import { displayOf, epochOfStatement, epochsOf, type ResetCase, type ResetRelation, type ResetStatement, type Subject } from './model';
import { reference } from './reference';

const relations = (c: ResetCase, change: (r: ResetRelation, s: ResetStatement) => ResetRelation): ResetCase => ({
  ...c,
  statements: c.statements.map((s) => ({ ...s, relation: change(s.relation, s) })),
});

const misread = (read: (c: ResetCase) => ResetCase): Subject => (c) => reference(read(c));

const nextPart = (c: ResetCase, r: ResetRelation): ResetRelation => {
  if (!('clock' in r) || r.epoch === null) return r;
  const resets = c.resets?.[r.clock] ?? [];
  const now = resets.findIndex((x) => x.id === r.epoch);
  const next = resets[now + 1];
  return next ? { ...r, epoch: next.id } : r;
};

export const MISREADINGS: { name: string; subject: Subject }[] = [
  {
    name: 'an error turned into a correction with the wrong sign',
    subject: misread((c) =>
      relations(c, (r) => (r.kind === 'offset' ? { ...r, min: r.max === null ? null : 0 - r.max, max: r.min === null ? null : 0 - r.min } : r)),
    ),
  },
  { name: 'early and late swapped', subject: misread((c) => relations(c, (r) => (r.kind === 'reading' ? { ...r, early: r.late, late: r.early } : r))) },
  {
    name: 'every statement put before the first reset',
    subject: misread((c) =>
      relations(c, (r) => {
        if (!('clock' in r) || !r.epoch) return r;
        const { epoch: _, ...rest } = r;
        return (r.kind === 'offset' && typeof r.at === 'string' ? { ...rest, at: undefined } : rest) as ResetRelation;
      }),
    ),
  },
  { name: 'statements filed one reset too late', subject: misread((c) => relations(c, (r) => (r.kind === 'offset' && r.at === 'end' ? r : nextPart(c, r)))) },
  {
    name: 'statements of unknown side used all the same',
    subject: misread((c) =>
      relations(c, (r) => {
        if (!('clock' in r) || r.epoch !== null) return r;
        const { epoch: _, ...rest } = r;
        return rest as ResetRelation;
      }),
    ),
  },
  { name: 'resets taken in the reverse order', subject: misread((c) => ({ ...c, resets: Object.fromEntries(Object.entries(c.resets ?? {}).map(([k, v]) => [k, [...v].reverse()])) })) },
  {
    name: 'drift rate lost at a reset',
    subject: misread((c) => ({ ...c, resets: Object.fromEntries(Object.entries(c.resets ?? {}).map(([k, v]) => [k, v.map(({ rate: _, ...r }) => r)])) })),
  },
  {
    name: 'an error at a reset taken to hold throughout',
    subject: misread((c) =>
      relations(c, (r) => {
        if (r.kind !== 'offset' || typeof r.at !== 'string') return r;
        const { at: _, ...rest } = r;
        return rest;
      }),
    ),
  },
  {
    name: 'the stated time of a reset ignored',
    subject: misread((c) => {
      const resets = new Set(Object.values(c.resets ?? {}).flatMap((list) => list.map((r) => r.event)));
      return { ...c, statements: c.statements.filter((s) => !((s.relation.kind === 'at' || s.relation.kind === 'within') && resets.has(s.relation.event))) };
    }),
  },
  {
    name: 'a display at a reset given to the other side',
    subject: misread((c) =>
      relations(c, (r, s) => {
        const display = displayOf(c, s);
        if (!display || r.kind !== 'reading') return r;
        const parts = epochsOf(c, r.clock);
        const now = parts.findIndex((e) => e.key === epochOfStatement(s));
        const other = parts[display.side === 'before' ? now + 1 : now - 1]!;
        const { epoch: _, ...rest } = r;
        return other.begin ? { ...rest, epoch: other.begin.id } : rest;
      }),
    ),
  },
  {
    name: 'one clash in any part sets aside the whole clock',
    subject: (c) => {
      const first = reference(c);
      if (first.clashing.length === 0) return first;
      const bad = new Set(first.clashing.map((key) => key.split('@')[0]));
      return reference({ ...c, statements: c.statements.filter((s) => !('clock' in s.relation && bad.has(s.relation.clock))) });
    },
  },
  {
    name: 'a check taken to be at the start of its range',
    subject: misread((c) => relations(c, (r) => (r.kind === 'calibration' ? { ...r, max: r.min } : r))),
  },
];

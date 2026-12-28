// Ways of getting a what-if scenario wrong, each made by bending a working one.
// The checker has to object to every one of them.
import { unassigned, type ResetCase, type ResetStatement } from '../resets/model';
import { analyse } from '../resets/reference';
import { clean, without, type Scenarios } from './check';

const change = (c: ResetCase, to: (s: ResetStatement) => ResetStatement): ResetCase => ({ ...c, statements: c.statements.map(to) });
const off = (c: ResetCase, ids: readonly string[]) => change(c, (s) => (ids.includes(s.id) ? { ...s, enabled: false } : s));
const inUse = (c: ResetCase) => c.statements.filter((s) => s.enabled && !unassigned(s)).map((s) => s.id);

export function wrongScenarios(right: Scenarios): { name: string; subject: Scenarios }[] {
  /** Works out the scenario from a different case than the right one. */
  const from = (bend: (c: ResetCase, id: string) => ResetCase): Scenarios => ({
    ...right,
    scenario: (c, id) => right.scenario(bend(c, id), id),
  });
  const offering = (list: (c: ResetCase) => string[]): Scenarios => ({ ...right, candidates: list });

  return [
    { name: 'what was set aside stays set aside', subject: from((c) => off(c, analyse(c).answer.withheld)) },
    { name: 'every statement offered is left out together', subject: from((c) => off(c, right.candidates(c))) },
    {
      name: 'the answer for the case as it stands is shown again',
      subject: { ...right, scenario: (c) => right.scenario(c, '') },
    },
    {
      name: 'the next statement is left out instead',
      subject: {
        ...right,
        scenario: (c, id) => {
          const ids = inUse(c);
          return right.scenario(c, ids[(ids.indexOf(id) + 1) % ids.length]!);
        },
      },
    },
    {
      name: 'further statements are dropped until nothing contradicts',
      subject: {
        ...right,
        scenario: (c, id) => {
          let left = without(c, id);
          for (;;) {
            const { answer } = analyse(left);
            if (clean(answer)) return right.scenario(left, id);
            const next = right.candidates(left)[0];
            if (next === undefined) return right.scenario(left, id);
            left = off(left, [next]);
          }
        },
      },
    },
    {
      name: 'a contradiction that is left is not mentioned',
      subject: { ...right, scenario: (c, id) => ({ ...right.scenario(c, id), consistent: true }) },
    },
    {
      name: 'the side of each reset is forgotten',
      subject: from((c) =>
        change(c, (s) => {
          if (!('epoch' in s.relation)) return s;
          const { epoch: _, ...relation } = s.relation;
          return { ...s, relation: 'at' in relation && typeof relation.at === 'string' ? { ...relation, at: undefined } : relation };
        }),
      ),
    },
    {
      name: 'resets are left out of the scenario',
      subject: from((c) => {
        const { resets: _, ...rest } = c;
        return change(rest, (s) => {
          if (!('clock' in s.relation)) return s;
          const { epoch: __, ...relation } = s.relation as typeof s.relation & { epoch?: string | null };
          return { ...s, relation: 'at' in relation && typeof relation.at === 'string' ? { ...relation, at: undefined } : relation };
        });
      }),
    },
    {
      name: 'drifting clocks are taken to keep almost perfect time',
      subject: from((c) => {
        const slight = { seconds: 1, per: 'week' } as const;
        const { rates, resets, ...rest } = c;
        return {
          ...rest,
          ...(rates && { rates: Object.fromEntries(Object.keys(rates).map((k) => [k, slight])) }),
          resets: Object.fromEntries(
            Object.entries(resets ?? {}).map(([k, list]) => [k, list.map((r) => (r.rate ? { ...r, rate: slight } : r))]),
          ),
        };
      }),
    },
    { name: 'statements switched off are used again', subject: from((c) => change(c, (s) => ({ ...s, enabled: true }))) },
    { name: 'one suspect is never offered', subject: offering((c) => right.candidates(c).slice(1)) },
    { name: 'every statement is offered', subject: offering((c) => (right.candidates(c).length > 0 ? inUse(c) : [])) },
    {
      name: 'only statements about clocks are offered',
      subject: offering((c) => right.candidates(c).filter((id) => 'clock' in c.statements.find((s) => s.id === id)!.relation)),
    },
    {
      name: 'only the loops are offered, not what was set aside',
      subject: offering((c) => [...new Set(right.loops(c).flatMap((l) => l.ids))]),
    },
    {
      name: 'contradictions at a reset are not reported',
      subject: { ...right, contradictions: (c) => ({ ...right.contradictions(c), ties: [] }) },
    },
    {
      name: 'a loop that takes in more than it needs',
      subject: { ...right, loops: (c) => right.loops(c).map((l) => ({ ...l, ids: [...new Set([...l.ids, ...inUse(c)])] })) },
    },
  ];
}

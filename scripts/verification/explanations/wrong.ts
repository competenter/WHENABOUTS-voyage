// Ways of explaining wrongly, each made by bending what a working one says. The
// checker has to object to every one of them.
import type { Chain, Explained, Explainer, Side, Step } from './check';

export function wrongExplanations(right: Explainer): { name: string; subject: Explainer }[] {
  const explaining = (bend: (e: Explained) => Explained): Explainer => ({
    ...right,
    explain: (c, without, reference, event) => bend(right.explain(c, without, reference, event)),
  });
  const sides = (bend: (s: Side) => Side) => explaining((e) => ({ ...e, earliest: bend(e.earliest), latest: bend(e.latest) }));
  const chains = (bend: (c: Chain) => Chain) => sides((s) => (s.chain ? { ...s, chain: bend(s.chain) } : s));
  const steps = (bend: (s: Step) => Step) => chains((c) => ({ ...c, steps: c.steps.map(bend) }));
  const words = (from: RegExp, to: string) => (lines: string[]) => lines.map((line) => line.replace(from, to));

  return [
    {
      name: 'the case as it stands is explained in place of the what-if',
      subject: { ...right, explain: (c, _, reference, event) => right.explain(c, null, reference, event) },
    },
    {
      name: 'the statement left out is cited',
      subject: {
        ...right,
        explain: (c, without, reference, event) => {
          const e = right.explain(c, without, reference, event);
          const chain = e.latest.chain;
          if (!without || !chain) return e;
          const [first, ...rest] = chain.steps;
          return { ...e, latest: { ...e.latest, chain: { ...chain, steps: [{ ...first!, statementId: without, also: [] }, ...rest] } } };
        },
      },
    },
    { name: 'a step is missed out of a chain', subject: chains((c) => ({ ...c, steps: c.steps.slice(1) })) },
    { name: 'a limit is a minute out', subject: explaining((e) => ({ ...e, max: e.max === null ? null : e.max + 1 })) },
    {
      name: 'a statement the step does not need is cited with it',
      subject: steps((s) => (s.tie || !s.statementId || s.also.length > 0 ? s : { ...s, also: [s.statementId === 's1' ? 's2' : 's1'] })),
    },
    { name: 'fast and slow are exchanged in a sentence', subject: steps((s) => ({ ...s, sentence: s.sentence.replace(/(fast|slow)$/, (w) => (w === 'fast' ? 'slow' : 'fast')) })) },
    { name: 'the running limit is left at the start', subject: chains((c) => ({ ...c, steps: c.steps.map((s) => ({ ...s, running: c.steps[0]!.running })) })) },
    {
      name: 'the sign of a clock error is turned round',
      subject: explaining((e) => ({
        ...e,
        clocks: e.clocks.map((u) => ({ ...u, ahead: u.ahead && { min: u.ahead.max === null ? null : 0 - u.ahead.max, max: u.ahead.min === null ? null : 0 - u.ahead.min } })),
      })),
    },
    { name: 'a drift rate is said as a day when it is a week', subject: explaining((e) => ({ ...e, clocks: e.clocks.map((u) => ({ ...u, words: words(/a (day|week)\./, 'an hour.')(u.words) })) })) },
    { name: 'the change in drift allowed is halved', subject: steps((s) => ({ ...s, notes: words(/changed by at most .+?\./, 'changed by at most 1 sec.')(s.notes) })) },
    { name: 'a clock is left out', subject: explaining((e) => ({ ...e, clocks: e.clocks.slice(1) })) },
    { name: 'a reset is said to have a time', subject: explaining((e) => ({ ...e, resets: e.resets.map((r) => ({ ...r, words: words(/When that was is not known\./, 'That was at Day 1 09:00.')(r.words) })) })) },
    { name: 'errors are said to carry across a reset', subject: explaining((e) => ({ ...e, resets: e.resets.map((r) => ({ ...r, words: words(/^How far out it was before the reset is not carried over to after it\.$/, 'What it showed links its error on both sides.')(r.words) })) })) },
    { name: 'a side set aside at a reset is not mentioned', subject: explaining((e) => ({ ...e, resets: e.resets.map((r) => ({ ...r, setAside: [] })) })) },
    { name: 'a statement set aside is not listed', subject: explaining((e) => ({ ...e, unused: e.unused.filter((u) => u.why === 'off') })) },
    { name: 'what an open side rests on is not said', subject: sides((s) => (s.open ? { ...s, open: { events: [], clocks: s.open.clocks } } : s)) },
    {
      name: 'an unanchored event is given a time',
      subject: explaining((e) => (e.status === 'unanchored' ? { ...e, status: 'bounded', min: 0, max: 0 } : e)),
    },
    { name: 'a contradiction is not named', subject: explaining((e) => ({ ...e, conflicts: [] })) },
    {
      name: 'what came back into use is not mentioned',
      subject: { ...right, changes: (c, w, event) => right.changes(c, w, event).map((x) => ({ ...x, restored: [] })) },
    },
    {
      name: 'every change is called a tightening',
      subject: { ...right, changes: (c, w, event) => right.changes(c, w, event).map((x) => (x.change === 'looser' ? { ...x, change: 'tighter' } : x)) },
    },
    { name: 'every suspect is said to be filed wrongly', subject: { ...right, reasons: (c) => right.reasons(c).map((r) => ({ ...r, ground: 'filed' })) } },
    {
      name: 'no one statement is said to explain anything set aside beside a reset',
      subject: { ...right, reasons: (c) => right.reasons(c).map((r) => (r.ground === 'beside' ? { ...r, text: `no one statement explains the clash, and ${r.text}` } : r)) },
    },
  ];
}

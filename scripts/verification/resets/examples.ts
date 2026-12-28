// Worked examples with their answers, taken from docs/design/clock-resets.md and
// worked by hand. Neither solver produced these numbers.
import type { ResetCase, ResetRelation, ResetStatement } from './model';

export const at = (day: number, hours: number, minutes: number) => (day - 1) * 1440 + hours * 60 + minutes;

type Bounds = [number | null, number | null];

export interface Expected {
  /** Events not listed are not checked. */
  windows: Record<string, Bounds | 'unanchored' | 'conflicted'>;
  gaps?: Record<string, Bounds>;
  clashing?: string[];
  withheld?: string[];
  setAside?: string[];
  unassigned?: string[];
}

export interface Example {
  name: string;
  case: ResetCase;
  expected: Expected;
}

/** A display of hours and minutes, which hides the seconds. */
const read = (id: string, event: string, shown: number, epoch?: string | null, clock = 'k1'): ResetStatement =>
  said(id, { kind: 'reading', event, clock, shown, early: 0, late: 1, ...(epoch !== undefined && { epoch }) });
/** What a clock was set to, which is exact. */
const setTo = (id: string, event: string, shown: number, epoch: string): ResetStatement =>
  said(id, { kind: 'reading', event, clock: 'k1', shown, early: 0, late: 0, epoch });
const offset = (id: string, min: number | null, max: number | null, extra: { epoch?: string | null; at?: number | 'start' | 'end'; clock?: string } = {}) =>
  said(id, { kind: 'offset', clock: 'k1', min, max, ...extra });
const check = (id: string, shown: number, from: number, to = from, epoch?: string) =>
  said(id, { kind: 'calibration', clock: 'k1', shown, early: 0, late: 1, min: from, max: to, ...(epoch && { epoch }) });
const known = (id: string, event: string, time: number) => said(id, { kind: 'at', event, time });
const within = (id: string, event: string, min: number, max: number) => said(id, { kind: 'within', event, min, max });
const said = (id: string, relation: ResetRelation): ResetStatement => ({ id, relation, enabled: true });

const one = (events: string[], statements: ResetStatement[], more: Partial<ResetCase> = {}): ResetCase => ({
  events,
  clocks: ['k1'],
  resets: { k1: [{ id: 'r1', event: 'Reset' }] },
  statements,
  ...more,
});

const DRIFT = { seconds: 30, per: 'day' } as const;
const drifting = (events: string[], statements: ResetStatement[]): ResetCase =>
  one(events, statements, { rates: { k1: DRIFT }, resets: { k1: [{ id: 'r1', event: 'Reset', rate: DRIFT }] } });

// Example 8, which also serves the case of a reading whose side is unknown.
const eight = [
  check('s1', at(1, 9, 8), at(1, 9, 0)),
  within('s2', 'Reset', at(3, 9, 0), at(3, 17, 0)),
  offset('s3', -1, 1, { at: 'start', epoch: 'r1' }),
  read('s4', 'Door', at(3, 12, 0)),
  read('s5', 'Van', at(3, 14, 0), 'r1'),
  read('s6', 'Gate', at(6, 10, 0), 'r1'),
];
const eightWindows: Expected['windows'] = {
  Door: [at(3, 11, 49), at(3, 11, 55)],
  Reset: [at(3, 11, 49), at(3, 14, 3)],
  Van: [at(3, 13, 58), at(3, 14, 3)],
  Gate: [at(6, 9, 57), at(6, 10, 4)],
};

const unknownReset = [
  offset('s1', 8, 12),
  read('s2', 'Door', at(1, 9, 0)),
  read('s3', 'Van', at(1, 9, 10)),
  read('s4', 'Lights', at(1, 11, 0), 'r1'),
  read('s5', 'Dog', at(1, 11, 25), 'r1'),
];

// A camera put right at noon on the third day, a server that also saw Van, and a till on its own.
const camera = (changes: { statements?: ResetStatement[]; dated?: number; server?: number } = {}): ResetCase => ({
  events: ['Door', 'Van', 'Lights', 'Backup', 'Sale', 'Reset'],
  clocks: ['k1', 'server', 'till'],
  resets: { k1: [{ id: 'r1', event: 'Reset' }] },
  statements: [
    offset('s1', 10, 10),
    offset('s2', 0, 0, { epoch: 'r1', at: 'start' }),
    known('s3', 'Reset', changes.dated ?? at(3, 12, 0)),
    read('s4', 'Door', at(2, 20, 0)),
    read('s5', 'Van', at(2, 21, 20)),
    read('s6', 'Lights', at(4, 8, 30), 'r1'),
    offset('s7', 0, 2, { clock: 'server' }),
    read('s8', 'Van', changes.server ?? at(2, 21, 12), undefined, 'server'),
    read('s9', 'Backup', at(2, 22, 5), undefined, 'server'),
    offset('s10', 1, 3, { clock: 'till' }),
    read('s11', 'Sale', at(2, 15, 30), undefined, 'till'),
    ...(changes.statements ?? []),
  ],
});
const untouched: Expected['windows'] = {
  Door: [at(2, 19, 50), at(2, 19, 51)],
  Van: [at(2, 21, 10), at(2, 21, 11)],
  Lights: [at(4, 8, 30), at(4, 8, 31)],
  // Both clocks saw Van, which puts the server at least a minute ahead.
  Backup: [at(2, 22, 3), at(2, 22, 5)],
  Sale: [at(2, 15, 27), at(2, 15, 30)],
};
// What the server alone gives, once the camera's reading of Van is not used.
const serverAlone = { Van: [at(2, 21, 10), at(2, 21, 13)] as Bounds, Backup: [at(2, 22, 3), at(2, 22, 6)] as Bounds };

export const EXAMPLES: Example[] = [
  {
    name: '1. put right exactly',
    case: one(
      ['Door', 'Reset', 'Van'],
      [
        known('s1', 'Reset', at(1, 14, 40)),
        read('s2', 'Reset', at(1, 14, 32)),
        offset('s3', 0, 0, { epoch: 'r1', at: 'start' }),
        read('s4', 'Door', at(1, 13, 10)),
        read('s5', 'Van', at(1, 15, 5), 'r1'),
      ],
    ),
    expected: { windows: { Door: [at(1, 13, 17), at(1, 13, 19)], Van: [at(1, 15, 5), at(1, 15, 6)] } },
  },
  {
    name: '2. put right to within a minute',
    case: one(
      ['Door', 'Reset', 'Van'],
      [
        within('s1', 'Reset', at(1, 14, 40), at(1, 14, 41)),
        read('s2', 'Reset', at(1, 14, 32)),
        setTo('s3', 'Reset', at(1, 14, 40), 'r1'),
        read('s4', 'Door', at(1, 13, 10)),
        read('s5', 'Van', at(1, 15, 5), 'r1'),
      ],
    ),
    expected: { windows: { Door: [at(1, 13, 17), at(1, 13, 20)], Van: [at(1, 15, 5), at(1, 15, 7)] } },
  },
  {
    name: '3. reset by an unknown amount',
    case: one(['Door', 'Van', 'Reset', 'Lights', 'Dog'], unknownReset),
    expected: {
      windows: {
        Door: [at(1, 8, 48), at(1, 8, 53)],
        Van: [at(1, 8, 58), at(1, 9, 3)],
        Reset: [at(1, 8, 58), null],
        Lights: [at(1, 8, 58), null],
        Dog: [at(1, 9, 22), null],
      },
      gaps: { 'Lights>Dog': [24, 26] },
    },
  },
  {
    name: '4. known time, unknown correction',
    case: one(['Door', 'Van', 'Reset', 'Lights', 'Dog'], [...unknownReset, known('s6', 'Reset', at(1, 10, 30))]),
    expected: {
      windows: { Door: [at(1, 8, 48), at(1, 8, 53)], Lights: [at(1, 10, 30), null], Dog: [at(1, 10, 54), null] },
    },
  },
  {
    name: '4b. and then one time after it',
    case: one(['Door', 'Van', 'Reset', 'Lights', 'Dog'], [...unknownReset, known('s6', 'Reset', at(1, 10, 30)), known('s7', 'Dog', at(1, 11, 41))]),
    expected: {
      windows: {
        Door: [at(1, 8, 48), at(1, 8, 53)],
        Van: [at(1, 8, 58), at(1, 9, 3)],
        Lights: [at(1, 11, 15), at(1, 11, 17)],
      },
    },
  },
  {
    name: '5. known display, known true time',
    case: one(
      ['Reset', 'Alarm'],
      [within('s1', 'Reset', at(4, 3, 12), at(4, 3, 13)), setTo('s2', 'Reset', at(1, 0, 0), 'r1'), read('s3', 'Alarm', at(1, 5, 40), 'r1')],
    ),
    expected: { windows: { Alarm: [at(4, 8, 52), at(4, 8, 54)] } },
  },
  {
    name: '6. two resets on one device',
    case: one(
      ['Bell', 'Step', 'Gate', 'Sync', 'Shop'],
      [
        check('s1', at(1, 6, 3), at(1, 6, 0)),
        read('s2', 'Bell', at(1, 7, 0)),
        read('s3', 'Step', at(1, 8, 5)),
        read('s4', 'Step', at(1, 8, 0), 'r1'),
        read('s5', 'Gate', at(1, 12, 0), 'r1'),
        within('s6', 'Sync', at(1, 18, 0), at(1, 18, 1)),
        setTo('s7', 'Sync', at(1, 18, 0), 'r2'),
        read('s8', 'Shop', at(1, 20, 0), 'r2'),
      ],
      { resets: { k1: [{ id: 'r1', event: 'Step' }, { id: 'r2', event: 'Sync' }] } },
    ),
    expected: {
      windows: {
        Bell: [at(1, 6, 56), at(1, 6, 58)],
        Step: [at(1, 8, 1), at(1, 8, 3)],
        Gate: [at(1, 12, 0), at(1, 12, 4)],
        Shop: [at(1, 20, 0), at(1, 20, 2)],
      },
    },
  },
  {
    name: '7. drift before and after',
    case: drifting(
      ['Door', 'Reset', 'Van'],
      [
        check('s1', at(1, 9, 8), at(1, 9, 0)),
        read('s2', 'Door', at(2, 21, 14)),
        known('s3', 'Reset', at(4, 15, 0)),
        read('s4', 'Reset', at(4, 15, 9)),
        read('s5', 'Reset', at(4, 15, 0), 'r1'),
        read('s6', 'Van', at(6, 21, 14), 'r1'),
      ],
    ),
    expected: { windows: { Door: [at(2, 21, 4), at(2, 21, 7)], Van: [at(6, 21, 11), at(6, 21, 17)] } },
  },
  {
    name: '8. a reset known only to an interval',
    case: drifting(['Door', 'Reset', 'Van', 'Gate'], eight),
    expected: { windows: eightWindows },
  },
  {
    name: '8b. a reading whose side is not known',
    case: drifting(['Door', 'Reset', 'Van', 'Gate', 'Cat'], [...eight, read('s7', 'Cat', at(3, 13, 0), null)]),
    expected: { windows: { ...eightWindows, Cat: 'unanchored' }, unassigned: ['s7'] },
  },
  {
    name: 'an error stated for just before a reset, for a drifting clock',
    case: one(
      ['Door', 'Reset'],
      [known('s1', 'Reset', at(2, 12, 0)), offset('s2', 5, 5, { at: 'end' }), read('s3', 'Door', at(1, 12, 0))],
      { rates: { k1: { seconds: 60, per: 'day' } } },
    ),
    expected: { windows: { Door: [at(1, 11, 53), at(1, 11, 58)] } },
  },
  { name: 'isolation: nothing wrong', case: camera(), expected: { windows: untouched } },
  {
    name: 'isolation: the first part contradicts itself',
    case: camera({ statements: [offset('s12', 30, 30)] }),
    expected: { windows: { ...untouched, Door: 'unanchored', ...serverAlone }, clashing: ['k1'] },
  },
  {
    name: 'isolation: the later part contradicts itself',
    case: camera({ statements: [offset('s12', 5, 5, { epoch: 'r1' })] }),
    expected: { windows: { ...untouched, Lights: 'unanchored' }, clashing: ['k1@r1'] },
  },
  {
    name: 'isolation: the reset is dated wrongly',
    case: camera({ dated: at(2, 12, 0) }),
    expected: {
      // The date is one of the things in dispute, so nothing is measured against it.
      windows: { ...untouched, Door: 'unanchored', ...serverAlone, Reset: [null, at(4, 8, 31)] },
      setAside: ['r1 before'],
      withheld: ['s3', 's4', 's5'],
    },
  },
  {
    name: 'isolation: one event read on both sides is the reset',
    case: {
      ...camera({ statements: [read('s12', 'Once', at(3, 12, 10)), read('s13', 'Once', at(3, 12, 0), 'r1')] }),
      events: ['Door', 'Van', 'Lights', 'Backup', 'Sale', 'Reset', 'Once'],
    },
    expected: { windows: { ...untouched, Once: [at(3, 12, 0), at(3, 12, 0)] } },
  },
  {
    name: 'isolation: an event read on both sides, a day apart',
    case: camera({ statements: [read('s12', 'Van', at(3, 21, 20), 'r1')] }),
    expected: { windows: { Door: 'conflicted', Van: 'conflicted', Lights: 'conflicted', Backup: 'conflicted', Sale: untouched.Sale! } },
  },
  {
    name: 'isolation: another clock disagrees about a shared event',
    case: camera({ server: at(2, 23, 0) }),
    expected: {
      windows: { Door: 'conflicted', Van: 'conflicted', Backup: 'conflicted', Lights: untouched.Lights!, Sale: untouched.Sale! },
    },
  },
  {
    name: 'isolation: the second of two resets is dated wrongly',
    case: {
      ...camera({
        statements: [
          known('s12', 'Swap', at(3, 13, 0)),
          check('s13', at(4, 8, 0), at(4, 8, 0), at(4, 8, 0), 'r1'),
          read('s14', 'Dog', at(5, 10, 0), 'r2'),
          offset('s15', 0, 0, { epoch: 'r2', at: 'start' }),
        ],
      }),
      events: ['Door', 'Van', 'Lights', 'Backup', 'Sale', 'Reset', 'Swap', 'Dog'],
      resets: { k1: [{ id: 'r1', event: 'Reset' }, { id: 'r2', event: 'Swap' }] },
    },
    expected: {
      windows: { ...untouched, Lights: 'unanchored', Dog: [at(5, 10, 0), at(5, 10, 1)] },
      setAside: ['r2 before'],
      withheld: ['s12', 's13', 's2', 's6'],
    },
  },
  {
    name: 'several resets in a row, little known between them',
    case: one(
      ['Door', 'A', 'B', 'Middle', 'C', 'Late'],
      [
        offset('s1', 8, 12),
        read('s2', 'Door', at(1, 9, 0)),
        read('s3', 'Middle', at(1, 3, 0), 'r2'),
        check('s4', at(1, 15, 0), at(1, 15, 0), at(1, 15, 0), 'r3'),
        read('s5', 'Late', at(1, 16, 0), 'r3'),
      ],
      { resets: { k1: [{ id: 'r1', event: 'A' }, { id: 'r2', event: 'B' }, { id: 'r3', event: 'C' }] } },
    ),
    expected: {
      windows: {
        Door: [at(1, 8, 48), at(1, 8, 53)],
        // A check made after the third reset puts all three before it.
        A: [at(1, 8, 48), at(1, 15, 0)],
        Middle: [at(1, 8, 48), at(1, 15, 0)],
        C: [at(1, 8, 48), at(1, 15, 0)],
        Late: [at(1, 15, 59), at(1, 16, 1)],
      },
    },
  },
  {
    name: 'another clock carries a time across a reset',
    case: {
      events: ['Door', 'Van', 'Reset', 'Lights', 'Dog'],
      clocks: ['k1', 'server'],
      resets: { k1: [{ id: 'r1', event: 'Reset' }] },
      statements: [
        offset('s1', 0, 0, { clock: 'server' }),
        read('s2', 'Door', at(1, 9, 0), undefined, 'server'),
        read('s3', 'Door', at(1, 9, 10)),
        read('s4', 'Van', at(1, 10, 10)),
        read('s5', 'Lights', at(1, 12, 0), undefined, 'server'),
        read('s6', 'Lights', at(1, 12, 5), 'r1'),
        read('s7', 'Dog', at(1, 13, 0), 'r1'),
      ],
    },
    expected: { windows: { Van: [at(1, 9, 59), at(1, 10, 2)], Dog: [at(1, 12, 54), at(1, 12, 57)], Reset: [at(1, 9, 59), at(1, 12, 1)] } },
  },
  {
    name: 'two sides of a reset that cannot both be true',
    case: one(
      ['Post', 'Reset', 'Bell'],
      [known('s1', 'Post', at(1, 15, 0)), known('s2', 'Bell', at(1, 12, 0)), read('s3', 'Post', at(1, 15, 0)), read('s4', 'Bell', at(1, 12, 0), 'r1')],
    ),
    expected: {
      // Any one of the four statements could be the mistake, so none is relied on.
      windows: { Post: 'unanchored', Bell: 'unanchored', Reset: 'unanchored' },
      setAside: ['r1 after', 'r1 before'],
      withheld: ['s1', 's2', 's3', 's4'],
    },
  },
  {
    name: 'a display at a reset that its own check rules out',
    case: one(
      ['Door', 'Reset'],
      [
        said('s1', { kind: 'calibration', clock: 'k1', shown: at(1, 9, 0), early: 0, late: 0, min: at(1, 9, 0), max: at(1, 9, 0) }),
        known('s2', 'Reset', at(1, 10, 0)),
        setTo('s3', 'Reset', at(1, 10, 30), 'r1'),
        said('s4', { kind: 'reading', event: 'Reset', clock: 'k1', shown: at(1, 10, 30), early: 0, late: 0 }),
        read('s5', 'Door', at(1, 8, 0)),
      ],
    ),
    expected: { windows: { Door: 'unanchored', Reset: 'unanchored' }, setAside: ['r1 before'], withheld: ['s1', 's2', 's4', 's5'] },
  },
  {
    // Drifting half a minute a minute from within a minute of true at the reset,
    // the camera cannot be three minutes fast so soon after. The check before the
    // reset separately casts doubt on the reset's time, which must not clear that.
    name: 'a reset time doubted twice over',
    case: one(
      ['Door', 'Reset'],
      [
        said('s1', { kind: 'calibration', clock: 'k1', shown: -2, early: 1, late: 0, min: 2, max: 2 }),
        read('s2', 'Door', 2, 'r1'),
        known('s3', 'Door', -1),
        offset('s4', -1, 1, { epoch: 'r1', at: 'start' }),
        within('s5', 'Reset', -1, 0),
      ],
      { rates: { k1: { seconds: 1800, per: 'hour' } }, resets: { k1: [{ id: 'r1', event: 'Reset', rate: { seconds: 1800, per: 'hour' } }] } },
    ),
    expected: { windows: { Door: 'conflicted', Reset: 'unanchored' }, setAside: ['r1 before'], withheld: ['s1', 's5'] },
  },
  // Lights belongs before the first reset and is filed after it. Nothing shows
  // that until the second reset, where the display and the check cannot both fit.
  // Left in, it would put Door long before the day began.
  {
    name: 'a misfiled reading that only shows at the next reset',
    case: one(
      ['Door', 'Lights', 'Reset', 'Again'],
      [
        known('s1', 'Lights', 600),
        read('s2', 'Lights', 580, 'r1'),
        read('s3', 'Door', 300),
        read('s4', 'Again', 2012, 'r1'),
        check('s5', 1975, 2005, 2005, 'r2'),
        read('s6', 'Reset', 980),
      ],
      { resets: { k1: [{ id: 'r1', event: 'Reset' }, { id: 'r2', event: 'Again' }] } },
    ),
    expected: {
      // The stated time of Lights could be the mistake as well as its reading.
      windows: { Door: 'unanchored', Lights: 'unanchored', Reset: 'unanchored', Again: 'unanchored' },
      setAside: ['r2 after', 'r2 before'],
      withheld: ['s1', 's2', 's4', 's5'],
    },
  },
  {
    name: 'a recorded step that neither check allows',
    case: one(
      ['Door', 'Reset', 'Lights'],
      [
        offset('s1', 0, 0),
        offset('s2', 0, 0, { epoch: 'r1' }),
        setTo('s3', 'Reset', at(1, 8, 5), 'r1'),
        said('s4', { kind: 'reading', event: 'Reset', clock: 'k1', shown: at(1, 9, 0), early: 0, late: 0 }),
        read('s5', 'Door', at(1, 7, 0)),
        read('s6', 'Lights', at(1, 10, 0), 'r1'),
      ],
    ),
    expected: {
      windows: { Door: 'unanchored', Lights: 'unanchored', Reset: 'unanchored' },
      setAside: ['r1 after', 'r1 before'],
      withheld: ['s1', 's2', 's3', 's4', 's5', 's6'],
    },
  },
  {
    name: 'an error at a reset that disagrees beside two checks that already clash',
    case: drifting(
      ['Reset', 'Door'],
      [
        known('s1', 'Reset', 0),
        check('s2', 100, 100, 100, 'r1'),
        check('s3', 200, 100, 100, 'r1'),
        offset('s4', 500, 501, { at: 'start', epoch: 'r1' }),
      ],
    ),
    // At most 4 seconds of drift in 100 minutes: no two of s2, s3 and s4 agree.
    expected: { windows: { Reset: [0, 0], Door: 'unanchored' }, clashing: ['k1@r1'] },
  },
  {
    name: 'errors at both ends of one part that only a reading shows to disagree',
    case: one(
      ['Reset', 'Again', 'Door'],
      [
        known('s1', 'Reset', 0),
        known('s2', 'Again', 1440),
        offset('s3', 0, 1, { at: 'start', epoch: 'r1' }),
        offset('s4', 100, 101, { at: 'end', epoch: 'r1' }),
        read('s5', 'Door', 700, 'r1'),
      ],
      {
        rates: { k1: DRIFT },
        resets: { k1: [{ id: 'r1', event: 'Reset', rate: DRIFT }, { id: 'r2', event: 'Again', rate: DRIFT }] },
      },
    ),
    // No two of s3, s4 and s5 clash: Door from s3 is about 700, and from s4 about 600.
    // Both stated reset times are in doubt, since without them nothing clashes.
    expected: { windows: { Reset: 'unanchored', Again: 'unanchored', Door: 'unanchored' }, clashing: ['k1@r1'], withheld: ['s1', 's2'] },
  },
];

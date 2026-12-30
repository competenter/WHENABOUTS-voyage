import type { Network, Relation, Statement } from '../src/engine';
import { AT_LIMITS, generate, shape, type Shape } from './reset-cases';

export interface Timed {
  label: string;
  network: Network;
}

const HOUR = 60;

function spoil(network: Network, relations: Relation[]): Network {
  // Takes the place of as many statements from the end, so that limits are kept.
  const wrong = relations.map((relation, i): Statement => ({ id: `w${i}`, description: '', enabled: true, origin: 'user', relation }));
  return { ...network, statements: [...network.statements.slice(0, network.statements.length - wrong.length), ...wrong] };
}

/** A known time an hour and more out, at the far end of the chain of events. */
const wrongTime = (size: Omit<Shape, 'drift'>, drift: boolean): Network => {
  const { network, times } = generate({ ...size, drift });
  const last = size.events - 1;
  return spoil(network, [{ kind: 'at', event: `e${last}`, time: times[last]! + 100 * HOUR }]);
};

/** Two errors stated for one part of a clock that cannot both be right. */
const wrongClock = (size: Omit<Shape, 'drift'>, drift: boolean): Network => {
  const { network, plan } = generate({ ...size, drift });
  const { clock, ahead } = plan[0]!;
  const middle = Math.floor(size.resets / 2);
  const part = middle > 0 ? { epoch: clock.resets![middle - 1]!.id } : {};
  return spoil(
    network,
    [50, 80].map((far): Relation => ({ kind: 'offset', clock: clock.id, min: ahead[middle]! + far, max: ahead[middle]! + far, ...part })),
  );
};

/** A reset said to have been a day before it was. */
const wrongReset = (size: Omit<Shape, 'drift'>, drift: boolean): Network => {
  const { network } = generate({ ...size, drift });
  const event = network.clocks[0]!.resets!.at(-1)!.event;
  return {
    ...network,
    statements: network.statements.map((s) =>
      s.relation.kind === 'within' && s.relation.event === event
        ? { ...s, relation: { ...s.relation, min: s.relation.min! - 1440, max: s.relation.max! - 1440 } }
        : s,
    ),
  };
};

const sizes: [string, Omit<Shape, 'drift'>][] = [
  ['20 events, 50 statements, 1 clock', shape(20, 50, 1, 0)],
  ['50 events, 200 statements, 3 clocks, 2 resets each', shape(50, 200, 3, 2)],
  ['200 events, 2,000 statements, 1 clock', shape(200, 2000, 1, 0)],
  ['200 events, 2,000 statements, 20 clocks', shape(200, 2000, 20, 0)],
  ['200 events, 2,000 statements, 5 clocks, 20 resets each', AT_LIMITS[0]!],
  ['200 events, 2,000 statements, 1 clock, 100 resets', AT_LIMITS[1]!],
];

/** Every event a set time after the one before, and both ends given a clock time that disagrees: one loop through them all. */
export function longChain(events = 200): Timed {
  const made = (id: string, relation: Relation): Statement => ({ id, description: '', enabled: true, origin: 'user', relation });
  return {
    label: `${events} events in one contradiction`,
    network: {
      events: Array.from({ length: events }, (_, i) => ({ id: `e${i}`, name: `Event ${i + 1}` })),
      clocks: [],
      statements: [
        made('start', { kind: 'at', event: 'e0', time: 0 }),
        ...Array.from({ length: events - 1 }, (_, i) => made(`g${i}`, { kind: 'difference', reference: `e${i}`, target: `e${i + 1}`, min: 1, max: 1 })),
        made('w0', { kind: 'at', event: `e${events - 1}`, time: 100 * HOUR }),
      ],
    },
  };
}

export function whatIfCases(): Timed[] {
  return sizes.flatMap(([label, size]) =>
    [false, true].flatMap((drift) => {
      const made: Timed[] = [
        { label: `${label}${drift ? ', drifting' : ''}: wrong time at the end of the chain`, network: wrongTime(size, drift) },
        { label: `${label}${drift ? ', drifting' : ''}: clock at odds with itself`, network: wrongClock(size, drift) },
      ];
      if (size.resets > 0) made.push({ label: `${label}${drift ? ', drifting' : ''}: wrong reset time`, network: wrongReset(size, drift) });
      return made;
    }),
  );
}

// The tutorial's own case. It is never saved, and never joins the user's.
import type { Network, Relation, Statement } from '../engine';

const said = (id: string, description: string, relation: Relation): Statement => ({
  id,
  description,
  relation,
  enabled: true,
  origin: 'user',
  typed: true,
});

const EVENTS = [
  { id: 'e1', name: 'Gates open' },
  { id: 'e2', name: 'Drums start' },
  { id: 'e3', name: 'Fireworks' },
];

const CAMERA = { id: 'c1', name: 'Gate camera' };

export const PRACTICE: Statement[] = [
  said('s1', 'The gates opened at six', { kind: 'at', event: 'e1', time: 1080 }),
  said('s2', 'The drums started 10 to 20 minutes after the gates', { kind: 'between', reference: 'e1', target: 'e2', min: 10, max: 20 }),
  said('s3', 'The fireworks came 30 to 45 minutes after the drums', { kind: 'between', reference: 'e2', target: 'e3', min: 30, max: 45 }),
  said('s4', 'The gate camera runs 4 to 6 minutes fast', { kind: 'offset', clock: 'c1', min: 4, max: 6 }),
  said('s5', 'The camera showed 18:52 at the first firework', { kind: 'reading', event: 'e3', clock: 'c1', shown: 1132, early: 0, late: 1 }),
  said('s6', 'A neighbour: the fireworks had started by half past six', { kind: 'within', event: 'e3', min: null, max: 1110 }),
];

/** The practice case with only its first few statements made. */
export const practice = (statements: number): Network => ({
  events: EVENTS,
  clocks: statements > 3 ? [CAMERA] : [],
  statements: PRACTICE.slice(0, statements),
});

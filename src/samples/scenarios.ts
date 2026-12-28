// Entirely fictional scenarios.
import type { Network, Relation, Statement, TimelineEvent } from '../engine/domain/types';

const event = (id: string, name: string): TimelineEvent => ({ id, name });
const said = (id: string, description: string, relation: Relation): Statement => ({
  id,
  description,
  relation,
  enabled: true,
  origin: 'user',
});

const time = (hours: number, minutes: number, day = 1) => (day - 1) * 1440 + hours * 60 + minutes;

export interface Scenario {
  id: string;
  title: string;
  network: Network;
}

export const openLabel = ({ title }: Scenario) => `open “${title}”`;
export const resetLabel = ({ title }: Scenario) => `reset “${title}”`;
export const NEW_CASE = 'start a new case';
export const IMPORTED = 'import a file';

/**
 * Whether a step with this label put another case in place of the one there. A
 * newer version saved by another tab is the same case, so it is not one.
 */
export const replacesCase = (label: string) =>
  label === NEW_CASE ||
  label === IMPORTED ||
  SCENARIOS.some((s) => label === openLabel(s) || label === resetLabel(s));

/** The sample this case began as, going by the steps that undo can still reach. */
export function openedSample(past: readonly { label: string }[]): Scenario | null {
  for (const { label } of [...past].reverse()) {
    if (label === NEW_CASE || label === IMPORTED) return null;
    const sample = SCENARIOS.find((s) => label === openLabel(s) || label === resetLabel(s));
    if (sample) return sample;
  }
  return null;
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'lantern',
    title: 'The lantern festival (anchored)',
    network: {
      clocks: [],
      events: [
        event('e1', 'Gates open'),
        event('e2', 'Drums start'),
        event('e3', 'First lantern'),
        event('e4', 'Fireworks'),
      ],
      statements: [
        said('s1', 'The gates opened at six', { kind: 'at', event: 'e1', time: 18 * 60 }),
        said('s2', 'Drums started 10–20 minutes after the gates', { kind: 'between', reference: 'e1', target: 'e2', min: 10, max: 20 }),
        said('s3', 'The drums were going before the first lantern', { kind: 'before', first: 'e2', second: 'e3' }),
        said('s4', 'The first lantern rose 5–15 minutes after the drums', { kind: 'between', reference: 'e2', target: 'e3', min: 5, max: 15 }),
        said('s5', 'Fireworks came at least half an hour after the first lantern', { kind: 'difference', reference: 'e3', target: 'e4', min: 30, max: null }),
        said('s6', 'Fireworks were within 90 minutes of the gates opening', { kind: 'between', reference: 'e1', target: 'e4', min: 0, max: 90 }),
      ],
    },
  },
  {
    id: 'greenhouse',
    title: 'The greenhouse (no known times)',
    network: {
      clocks: [],
      events: [
        event('e1', 'Door unlocked'),
        event('e2', 'Sprinklers on'),
        event('e3', 'Cat spotted'),
        event('e4', 'Kettle boiled'),
        event('e5', 'Tea poured'),
      ],
      statements: [
        said('s1', 'Sprinklers came on 15 minutes after I unlocked the door', { kind: 'exactly', reference: 'e1', target: 'e2', minutes: 15 }),
        said('s2', 'I saw the cat after the door was unlocked', { kind: 'after', subject: 'e3', reference: 'e1' }),
        said('s3', 'The cat was there before the sprinklers', { kind: 'before', first: 'e3', second: 'e2' }),
        said('s4', 'Tea was poured 2 to 5 minutes after the kettle', { kind: 'between', reference: 'e4', target: 'e5', min: 2, max: 5 }),
      ],
    },
  },
  {
    id: 'teapot',
    title: 'The missing teapot (contradiction)',
    network: {
      clocks: [],
      events: [event('e1', 'Guests arrive'), event('e2', 'Teapot vanishes'), event('e3', 'Alarm raised')],
      statements: [
        said('s1', 'Pim: the teapot vanished at least 30 minutes after guests arrived', { kind: 'difference', reference: 'e1', target: 'e2', min: 30, max: null }),
        said('s2', 'Juno: the alarm was raised 5–10 minutes after it vanished', { kind: 'between', reference: 'e2', target: 'e3', min: 5, max: 10 }),
        said('s3', 'Ossie: the alarm went up within 20 minutes of the guests arriving', { kind: 'between', reference: 'e1', target: 'e3', min: 0, max: 20 }),
      ],
    },
  },
  {
    id: 'railway',
    title: 'The model railway show (unreliable clocks)',
    network: {
      clocks: [
        { id: 'c1', name: 'Hall camera' },
        { id: 'c2', name: 'Signal box' },
        { id: 'c3', name: 'Ticket machine' },
        { id: 'c4', name: 'Tea room clock' },
        { id: 'c5', name: 'Toy stall till' },
      ],
      events: [
        event('e1', 'Cat on the line'),
        event('e2', 'Express derails'),
        event('e3', 'Tunnel lights fail'),
        event('e4', 'Glove handed in'),
        event('e5', 'Raffle drawn'),
        event('e6', 'Prize collected'),
        event('e7', 'Urn switched on'),
        event('e8', 'Tea ready'),
      ],
      statements: [
        said('s1', 'The hall camera runs 8 to 12 minutes fast', { kind: 'offset', clock: 'c1', min: 8, max: 12 }),
        said('s2', 'On the hall camera, the express comes off at 14:14', { kind: 'reading', event: 'e2', clock: 'c1', shown: time(14, 14), early: 0, late: 1 }),
        said('s3', 'On the hall camera, the tunnel goes dark at 14:41', { kind: 'reading', event: 'e3', clock: 'c1', shown: time(14, 41), early: 0, late: 1 }),
        said('s4', 'The signal box clock is 2 to 5 minutes slow', { kind: 'offset', clock: 'c2', min: -5, max: -2 }),
        said('s5', 'The signal box logged the derailment at 14:02', { kind: 'reading', event: 'e2', clock: 'c2', shown: time(14, 2), early: 0, late: 1 }),
        said('s6', 'The cat was on the line 3 to 6 minutes before the express came off', { kind: 'between', reference: 'e1', target: 'e2', min: 3, max: 6 }),
        said('s7', 'The toy stall till said 12:10 at noon', { kind: 'calibration', clock: 'c5', shown: time(12, 10), early: 0, late: 1, min: time(12, 0), max: time(12, 0) }),
        said('s8', 'The same till said 17:25 when the show shut at five', { kind: 'calibration', clock: 'c5', shown: time(17, 25), early: 0, late: 1, min: time(17, 0), max: time(17, 0) }),
        said('s9', 'The till rang up a repair kit at 14:15, just as the express came off', { kind: 'reading', event: 'e2', clock: 'c5', shown: time(14, 15), early: 0, late: 1 }),
        said('s10', 'A glove was handed in when the till said 14:50', { kind: 'reading', event: 'e4', clock: 'c5', shown: time(14, 50), early: 0, late: 1 }),
        said('s11', 'The ticket machine is 1 to 3 minutes fast', { kind: 'offset', clock: 'c3', min: 1, max: 3 }),
        said('s12', 'The ticket machine printed the winning ticket at 15:31', { kind: 'reading', event: 'e5', clock: 'c3', shown: time(15, 31), early: 0, late: 1 }),
        said('s13', 'The tea room clock is up to 2 minutes slow', { kind: 'offset', clock: 'c4', min: -2, max: 0 }),
        said('s14', 'The raffle was drawn at 15:40 by the tea room clock', { kind: 'reading', event: 'e5', clock: 'c4', shown: time(15, 40), early: 0, late: 1 }),
        said('s15', 'The prize was collected 5 to 10 minutes after the draw', { kind: 'between', reference: 'e5', target: 'e6', min: 5, max: 10 }),
        said('s16', 'Tea was ready 20 to 25 minutes after the urn went on', { kind: 'between', reference: 'e7', target: 'e8', min: 20, max: 25 }),
      ],
    },
  },
  {
    id: 'marrow',
    title: 'The prize marrow (drifting clocks)',
    network: {
      clocks: [
        { id: 'c1', name: 'Gate camera', drift: { seconds: 30, per: 'day' } },
        { id: 'c2', name: 'Water meter', drift: { seconds: 60, per: 'week' } },
      ],
      events: [
        event('e1', 'Van at the gate'),
        event('e2', 'Shed door opens'),
        event('e3', 'Tap turned on'),
        event('e4', 'Marrow missed'),
        event('e5', 'Judges arrive'),
      ],
      statements: [
        said('s1', 'The camera said 09:04 as the radio gave nine o’clock on the first morning', { kind: 'calibration', clock: 'c1', shown: time(9, 4), early: 0, late: 1, min: time(9, 0), max: time(9, 0) }),
        said('s2', 'On the third day the camera has a van at the gate at 14:21', { kind: 'reading', event: 'e1', clock: 'c1', shown: time(14, 21, 3), early: 0, late: 1 }),
        said('s3', 'On the fifth day the camera has the shed door opening at 06:47', { kind: 'reading', event: 'e2', clock: 'c1', shown: time(6, 47, 5), early: 0, late: 1 }),
        said('s4', 'The water meter said 08:58 at the same nine o’clock', { kind: 'calibration', clock: 'c2', shown: time(8, 58), early: 0, late: 1, min: time(9, 0), max: time(9, 0) }),
        said('s5', 'The meter logged the tap at 06:52 on the fifth day', { kind: 'reading', event: 'e3', clock: 'c2', shown: time(6, 52, 5), early: 0, late: 1 }),
        said('s6', 'Filling the can takes 9 to 11 minutes from opening the shed to turning on the tap', { kind: 'between', reference: 'e2', target: 'e3', min: 9, max: 11 }),
        said('s7', 'The marrow was missed 20 to 40 minutes after the shed was opened', { kind: 'between', reference: 'e2', target: 'e4', min: 20, max: 40 }),
        said('s8', 'The judges came at noon on the eighth day, by the church clock', { kind: 'at', event: 'e5', time: time(12, 0, 8) }),
        said('s9', 'The camera has the judges arriving at 12:06', { kind: 'reading', event: 'e5', clock: 'c1', shown: time(12, 6, 8), early: 0, late: 1 }),
      ],
    },
  },
];

import { openLabel, SCENARIOS, type Scenario } from '../samples/scenarios';
import { replaceCase } from './files';

/** Titles end in a note in brackets. Here a plainer line says that instead. */
export const shortTitle = ({ title }: Scenario) => title.replace(/ \([^)]*\)$/, '');

const ABOUT: Record<string, string> = {
  lantern: 'Four events that all fit',
  greenhouse: 'Nobody looked at a clock',
  teapot: 'Three people who can’t all be right',
  railway: 'Five clocks that don’t agree',
  marrow: 'Clocks that wander over a week',
};

export const SAMPLES = SCENARIOS.map((sample) => ({
  id: sample.id,
  title: shortTitle(sample),
  about: ABOUT[sample.id] ?? '',
  open: () => replaceCase(sample.network, openLabel(sample), `Open “${shortTitle(sample)}”?`, 'Open the sample'),
}));

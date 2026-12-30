import type { Network } from '../engine';
import { LIMITS, parseJson } from '../persistence/schema';
import { IMPORTED } from '../samples/scenarios';
import { getApp } from './appStore';
import { ask } from './Dialog';
import { focusSoon } from './focus';

const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`;

export const isEmpty = ({ events, clocks }: Network) => events.length === 0 && clocks.length === 0;

/** Asks before another case takes the place of one with anything in it. */
export function replaceCase(network: Network, label: string, title: string, yes: string, text = '') {
  const put = () => {
    if (!getApp().replaceNetwork(network, label)) return;
    scrollTo(0, 0);
    focusSoon('#timeline', '#new-event');
  };
  if (isEmpty(getApp().network)) return put();
  ask({ title, text: `${text}It replaces the case you have now. Undo brings that back.`, yes, onYes: put });
}

const refuse = (text: string) => ask({ title: 'That file could not be opened', text: `${text} Your case has not changed.` });

export async function openFile(input: HTMLInputElement) {
  const file = input.files?.[0];
  if (!file) return;
  if (file.size > LIMITS.bytes) {
    input.value = '';
    return refuse('File is too large.');
  }
  try {
    const result = parseJson(await file.text());
    if (!result.ok) return refuse(result.error);
    const { events, statements } = result.network;
    replaceCase(
      result.network,
      IMPORTED,
      `Open ${file.name}?`,
      'Open',
      `It has ${count(events.length, 'event')} and ${count(statements.length, 'statement')}. `,
    );
  } catch {
    refuse('The file could not be read.');
  } finally {
    input.value = '';
  }
}

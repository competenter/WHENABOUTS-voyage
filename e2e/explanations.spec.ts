import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  button,
  contradictions,
  failOnPageErrors,
  openFile,
  redo,
  sample,
  shot,
  stored,
  tabTo,
  undo,
} from './helpers';

failOnPageErrors();

const supposed = (page: Page, id: string) => page.getByRole('region', { name: `What if ${id} were wrong`, exact: true });
const explore = (page: Page) => button(contradictions(page), 'See what is in question, and why').click();
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('whenabouts.v1'));
const why = (page: Page, event: string) => page.getByRole('group', { name: `Why: ${event}`, exact: true });
const toggle = (page: Page, event: string) => button(page, `Why? ${event}`);
const now = (explanation: Locator) => explanation.getByRole('region', { name: 'Your case now' });
const then = (explanation: Locator) => explanation.getByRole('region', { name: /^What-if: without/ });
const summary = (column: Locator, text: string | RegExp) => column.locator('summary', { hasText: text });
const part = (column: Locator, text: string | RegExp) => column.locator('details').filter({ has: column.page().locator('summary', { hasText: text }) });

const EARLIEST = 'Why is this the earliest possible time?';
const LATEST = 'Why is this the latest possible time?';

async function open(page: Page, c: { events: string[]; clocks?: unknown[]; statements: [string, object][] }) {
  const events = c.events.map((name, i) => ({ id: `e${i + 1}`, name }));
  const statements = c.statements.map(([description, relation], i) => ({
    id: `s${i + 1}`,
    description,
    relation,
    enabled: true,
    origin: 'user',
  }));
  await openFile(page, JSON.stringify({ format: 'whenabouts', version: 4, events, clocks: c.clocks ?? [], statements }));
  await explore(page);
}

const gap = (reference: string, target: string, min: number, max: number) => ({ kind: 'difference', reference, target, min, max });

/** Two times for the bell that cannot both be right, and a cup some while after it. */
const bell = (cup = 'The cup broke five to twenty minutes after the bell') => ({
  events: ['Door', 'Bell', 'Cup'],
  statements: [
    ['The door was at nine sharp', { kind: 'at', event: 'e1', time: 540 }],
    ['The bell was ten minutes after the door', gap('e1', 'e2', 10, 10)],
    ['I heard the bell at noon', { kind: 'at', event: 'e2', time: 720 }],
    [cup, gap('e2', 'e3', 5, 20)],
  ] as [string, object][],
});

/** The saved reset case, with the gate reading that was taken after the reset filed as before it. */
async function misfiled(page: Page) {
  const c = JSON.parse(readFileSync(new URL('../tests/fixtures/v4-case.json', import.meta.url), 'utf8'));
  const reading = c.statements.find((s: { id: string }) => s.id === 's7');
  delete reading.relation.epoch;
  reading.description = reading.description.replace('camera after', 'camera before');
  await openFile(page, JSON.stringify(c));
  await explore(page);
}

test('explains each limit of a what-if, and changes nothing', async ({ page }) => {
  await open(page, bell());
  const before = await saved(page);
  const last = await undo(page).getAttribute('title');
  await button(page, 'What if s3?').click();
  await expect(toggle(page, 'Cup')).toHaveAttribute('aria-expanded', 'false');

  await toggle(page, 'Cup').click();
  await expect(toggle(page, 'Cup')).toHaveAttribute('aria-expanded', 'true');
  const cup = why(page, 'Cup');
  await expect(then(cup)).toContainText('Day 1 09:15 to Day 1 09:30');
  await expect(now(cup)).toContainText('no time fits');
  await expect(now(cup)).toContainText('cannot all be true, so no time is given');
  await expect(cup.getByRole('list', { name: 'What differs without s3' })).toContainText('It now has an earliest time.');

  // Nothing is set out until it is asked for.
  await expect(then(cup).getByRole('listitem')).toHaveCount(0);
  await summary(then(cup), EARLIEST).click();
  const earliest = part(then(cup), EARLIEST);
  await expect(earliest).toContainText('Because these 3 statements chain together.');
  await expect(earliest.getByRole('listitem')).toHaveCount(3);
  await expect(earliest).toContainText('“The door was at nine sharp”');
  await expect(earliest).toContainText('so: Cup is at least 5 min after Bell');
  await expect(earliest).toContainText('Cup is no earlier than Day 1 09:15');
  await expect(earliest).not.toContainText('I heard the bell at noon');
  await expect(earliest).toContainText('Set aside in your case now');

  await summary(then(cup), LATEST).click();
  await expect(part(then(cup), LATEST)).toContainText('Cup is no later than Day 1 09:30');
  await expect(then(cup)).toContainText('Left out s3 “I heard the bell at noon”');
  await summary(now(cup), 'Not in use here').click();
  await expect(part(now(cup), 'Not in use here').getByRole('listitem')).toHaveCount(4);
  await expect(part(now(cup), 'Not in use here')).toContainText('what is said of its events cannot all be true');
  await summary(then(cup), 'The sums').click();
  await expect(part(then(cup), 'The sums')).toContainText('t(Door) ≥ 540');
  await shot(cup, 'cup-without-s3.png');

  await summary(then(cup), EARLIEST).click();
  await expect(earliest.getByRole('listitem')).toHaveCount(0);
  await cup.getByRole('button', { name: 'Close explanation' }).click();
  await expect(cup).toHaveCount(0);
  await expect(toggle(page, 'Cup')).toBeFocused();

  expect(await saved(page)).toBe(before);
  await expect(undo(page)).toHaveAttribute('title', last!);
  await page.reload();
  await expect(page.getByRole('region', { name: 'What if' })).toHaveCount(0);
  expect(await saved(page)).toBe(before);
});

test('stays open from one suspect to the next, each explained from its own case', async ({ page }) => {
  await open(page, bell());
  await button(page, 'What if s3?').click();
  await toggle(page, 'Cup').click();
  await summary(then(why(page, 'Cup')), EARLIEST).click();

  await button(page, 'What if s1?').click();
  const cup = why(page, 'Cup');
  await expect(then(cup)).toContainText('Day 1 12:05 to Day 1 12:20');
  await expect(part(then(cup), EARLIEST)).toContainText('“I heard the bell at noon”');
  await expect(part(then(cup), EARLIEST)).not.toContainText('The door was at nine sharp');
  await expect(supposed(page, 's3')).toHaveCount(0);

  await button(page, 'What if s3?').click();
  await expect(part(then(why(page, 'Cup')), EARLIEST)).not.toContainText('I heard the bell at noon');
});

test('keeps an explanation through applying, undoing and redoing as before', async ({ page }) => {
  await open(page, bell());
  await button(page, 'What if s3?').click();
  await toggle(page, 'Cup').click();
  await summary(then(why(page, 'Cup')), EARLIEST).click();
  const events = (await stored(page)).events;

  await button(page, 'Switch off s3').click();
  await expect(page.locator('#what-if-applied')).toBeFocused();
  const enabled = async () => (await stored(page)).statements.map((s: { enabled: boolean }) => s.enabled);
  expect(await enabled()).toEqual([true, true, false, true]);
  await page.locator('#what-if-applied').getByRole('button', { name: 'Undo' }).click();
  expect(await enabled()).toEqual([true, true, true, true]);
  await redo(page).click();
  expect(await enabled()).toEqual([true, true, false, true]);
  expect((await stored(page)).events).toEqual(events);
});

test('can be opened, read and closed from the keyboard', async ({ page }) => {
  await open(page, bell());
  await tabTo(page, button(page, 'What if s3?'));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'What would change without s3' })).toBeFocused();
  await tabTo(page, toggle(page, 'Cup'));
  await page.keyboard.press('Enter');
  const cup = why(page, 'Cup');
  await expect(cup).toBeVisible();
  await tabTo(page, summary(then(cup), EARLIEST));
  await page.keyboard.press('Enter');
  await expect(part(then(cup), EARLIEST).getByRole('listitem')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(cup).toHaveCount(0);
  await expect(toggle(page, 'Cup')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(part(then(why(page, 'Cup')), EARLIEST).getByRole('listitem')).toHaveCount(3);
});

test('explains a gap between two events', async ({ page }) => {
  await sample(page, /missing teapot/);
  await explore(page);
  await button(page, 'What if s1?').click();
  await button(page, 'Why? Alarm raised after Teapot vanishes').click();
  const gapWhy = why(page, 'Alarm raised after Teapot vanishes');
  await expect(then(gapWhy)).toContainText('+5 min to +10 min');
  await summary(then(gapWhy), EARLIEST).click();
  await expect(part(then(gapWhy), EARLIEST)).toContainText('Alarm raised is at least 5 min after Teapot vanishes');
});

test('shows what is assumed of each clock and reset', async ({ page }) => {
  await misfiled(page);
  const before = await saved(page);
  await button(page, 'What if s7?').click();
  await toggle(page, 'Door opens').click();
  const door = why(page, 'Door opens');
  await expect(door.getByRole('list', { name: 'What differs without s7' })).toContainText('It rests on');

  await summary(then(door), 'Clock assumptions').click();
  await expect(part(then(door), 'Clock assumptions')).toContainText('can drift up to 30 sec a day');
  await expect(part(then(door), 'Clock assumptions')).toContainText('not a measured rate');
  await summary(then(door), 'Resets').click();
  await expect(part(then(door), 'Resets')).toContainText('Gate camera was reset at Camera put right.');
  await expect(part(then(door), 'Resets')).toContainText('The reset itself gives no time.');
  await summary(now(door), 'Not in use here').click();
  await expect(part(now(door), 'Not in use here')).toContainText('set aside at a reset');
  await shot(door, 'door-without-s7.png');

  await toggle(page, 'Gate shuts').click();
  await expect(then(why(page, 'Gate shuts'))).toContainText('Nothing in use ties Gate shuts');
  // Two explanations are open at once, and each can be closed on its own.
  await why(page, 'Door opens').getByRole('button', { name: 'Close explanation' }).click();
  await expect(why(page, 'Gate shuts')).toBeVisible();
  expect(await saved(page)).toBe(before);
});

test('says how far a drifting clock may have moved', async ({ page }) => {
  await open(page, {
    events: ['Door'],
    clocks: [{ id: 'c1', name: 'Hall camera', drift: { seconds: 30, per: 'day' } }],
    statements: [
      ['Checked at nine', { kind: 'calibration', clock: 'c1', shown: 544, early: 0, late: 1, min: 540, max: 540 }],
      ['The door on the hall camera', { kind: 'reading', event: 'e1', clock: 'c1', shown: 1274, early: 0, late: 1 }],
      ['I saw the door at eight', { kind: 'at', event: 'e1', time: 1200 }],
    ],
  });
  await button(page, 'What if s3?').click();
  await toggle(page, 'Door').click();
  const door = why(page, 'Door');
  await summary(then(door), LATEST).click();
  const latest = part(then(door), LATEST);
  await expect(latest).toContainText('“Checked at nine”');
  await expect(latest).toContainText('“The door on the hall camera”');
  await expect(latest).toContainText(/Between the two readings Hall camera moved on by at most 12 h \d+ min\. Drifting up to 30 sec a day/);
  await expect(latest).toContainText(/can have changed by at most \d+ sec\. That is the most you allow, not a measured rate\./);
});

test('fits a narrow screen with long wording', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page, bell(`The cup broke after the bell, ${'as I said to the others at the time '.repeat(3)}${'x'.repeat(60)}`));
  await button(page, 'What if s3?').click();
  await toggle(page, 'Cup').click();
  const cup = why(page, 'Cup');
  await summary(then(cup), EARLIEST).click();
  await expect(part(then(cup), EARLIEST)).toContainText('as I said to the others');
  const wider = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await wider()).toBeLessThanOrEqual(0);
  const box = (await then(cup).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  // One beneath the other.
  expect(box.y).toBeGreaterThan((await now(cup).boundingBox())!.y);
  await shot(page, 'narrow.png', { fullPage: true });
});

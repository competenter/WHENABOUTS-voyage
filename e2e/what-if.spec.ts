import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  addEvent,
  button,
  contradictions,
  expectTimes,
  failOnPageErrors,
  inspect,
  openFile,
  pane,
  redo,
  region,
  sample,
  shot,
  stored,
  tab,
  tabTo,
  timeline,
  undo,
  use,
} from './helpers';

failOnPageErrors();

const panel = (page: Page) => region(page, 'What if');
const supposed = (page: Page, id: string) => region(page, `What if ${id} were wrong`);
const suspects = (page: Page) => panel(page).getByRole('list', { name: 'Statements in question' }).locator(':scope > li');
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('whenabouts.v1'));
const enabled = async (page: Page, id: string) =>
  (await stored(page)).statements.find((s: { id: string }) => s.id === id).enabled as boolean;

const explore = (page: Page) => button(contradictions(page), 'See what is in question, and why').click();
const preview = (page: Page, id: string) => button(page, `What if ${id}?`).click();

async function teapot(page: Page) {
  await sample(page, /missing teapot/);
  await explore(page);
}

/** The saved reset case, with the gate reading that was taken after the reset filed as before it. */
async function misfiled(page: Page) {
  const c = JSON.parse(readFileSync(new URL('../tests/fixtures/v4-case.json', import.meta.url), 'utf8'));
  const reading = c.statements.find((s: { id: string }) => s.id === 's7');
  delete reading.relation.epoch;
  reading.description = reading.description.replace('camera after', 'camera before');
  await openFile(page, JSON.stringify(c));
}

/** Two quarrels that share nothing. */
async function twice(page: Page) {
  const events = ['Door', 'Bell', 'Kettle', 'Cup'].map((name, i) => ({ id: `e${i + 1}`, name }));
  const gap = (id: string, reference: string, target: string, minutes: number) => ({
    id,
    description: `${id}: ${minutes} minutes apart`,
    relation: { kind: 'difference', reference, target, min: minutes, max: minutes },
    enabled: true,
    origin: 'user',
  });
  const statements = [gap('s1', 'e1', 'e2', 5), gap('s2', 'e1', 'e2', 9), gap('s3', 'e3', 'e4', 2), gap('s4', 'e3', 'e4', 7)];
  await openFile(page, JSON.stringify({ format: 'whenabouts', version: 2, events, clocks: [], statements }));
}

test('closes a preview when another case takes its place, by import or by undo', async ({ page }) => {
  const quarrel = JSON.stringify({
    format: 'whenabouts',
    version: 1,
    events: [{ id: 'e1', name: 'Bank opens' }],
    statements: [540, 600].map((time, i) => ({
      id: `s${i + 1}`,
      description: `The bank opened at ${time}`,
      relation: { kind: 'at', event: 'e1', time },
      enabled: true,
      origin: 'user',
    })),
  });
  await teapot(page);
  await preview(page, 's2');
  await expect(page.getByRole('region', { name: 'What if s2 were wrong' })).toBeVisible();

  // The new case also has an s2, which nobody has asked to leave out.
  await openFile(page, quarrel, 'bank.json');
  await expect(page.getByRole('region', { name: /^What if / })).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);

  await explore(page);
  await preview(page, 's2');
  await undo(page).click();
  await expect(page.getByRole('region', { name: /^What if / })).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});

test('lists what is under suspicion, in its own words, without ranking it', async ({ page }) => {
  await sample(page, /missing teapot/);
  await expect(panel(page)).toHaveCount(0);
  await explore(page);
  await expect(panel(page)).toBeFocused();
  await expect(suspects(page)).toHaveCount(3);
  await expect(suspects(page).first()).toContainText('Pim: the teapot vanished at least 30 minutes after guests arrived');
  await expect(suspects(page).first()).toContainText('Events: Guests arrive, Teapot vanishes');
  await expect(suspects(page).first()).toContainText('s1, s2 and s3 cannot all be true: this is one of them.');
  await expect(panel(page)).toContainText('The order says nothing about which is more likely to be wrong');
  await expect(panel(page)).not.toContainText(/likely wrong|probably|suspicious/i);
});

test('previews, switches and goes back without writing anything', async ({ page }) => {
  await teapot(page);
  const before = await saved(page);

  await preview(page, 's1');
  await expect(button(page, 'What if s1?')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'What would change without s1' })).toBeFocused();
  await expect(supposed(page, 's1')).toContainText('is left out here only. Your case has not changed.');
  await expect(supposed(page, 's1').getByTestId('outcome')).toContainText('no contradiction is left. That does not show that s1 is wrong');
  await expect(supposed(page, 's1')).toContainText('What this changes is in the gaps between events');
  await expect(supposed(page, 's1')).toContainText('Alarm raised after Teapot vanishes: no time fits now, +5 min to +10 min');
  await shot(supposed(page, 's1'), 'teapot-without-s1.png');
  // The case itself still says what it said.
  await expectTimes(page, 'Alarm raised', 'no time fits');

  await preview(page, 's2');
  await expect(supposed(page, 's1')).toHaveCount(0);
  await expect(supposed(page, 's2').getByTestId('outcome')).toContainText('does not show that s2 is wrong');

  await button(page, 'Stop supposing').click();
  await expect(supposed(page, 's2')).toHaveCount(0);
  await expect(button(page, 'What if s2?')).toBeFocused();

  expect(await saved(page)).toBe(before);
  // The last thing there is to undo is still the opening of the sample.
  await expect(undo(page)).toHaveAttribute('title', /^Undo: open/);
});

test('forgets a preview on reload and keeps the case', async ({ page }) => {
  await teapot(page);
  const before = await saved(page);
  await preview(page, 's3');
  await expect(supposed(page, 's3')).toBeVisible();
  await page.reload();
  await expect(panel(page)).toHaveCount(0);
  await expect(contradictions(page)).toBeVisible();
  expect(await saved(page)).toBe(before);
});

test('switches a statement off only when asked, and takes it back every way', async ({ page }) => {
  await teapot(page);
  await preview(page, 's1');
  await expect(supposed(page, 's1')).toContainText('Switching s1 off keeps it in the case, not in use');
  await button(page, 'Switch off s1').click();

  const note = page.locator('#what-if-applied');
  await expect(note).toBeFocused();
  await expect(note).toContainText('s1 is switched off.');
  expect(await enabled(page, 's1')).toBe(false);
  expect((await stored(page)).statements).toHaveLength(3);
  await expect(contradictions(page)).toHaveCount(0);
  await tab(page, 'Statements');
  await expect(use(page, 's1')).not.toBeChecked();
  await pane(page, 'timeline');

  await note.getByRole('button', { name: 'Undo' }).click();
  expect(await enabled(page, 's1')).toBe(true);
  await expect(suspects(page)).toHaveCount(3);

  await redo(page).click();
  expect(await enabled(page, 's1')).toBe(false);
  await expect(contradictions(page)).toHaveCount(0);

  await button(page, 'Go to s1').click();
  await expect(use(page, 's1')).toBeFocused();
  await page.keyboard.press('Space');
  expect(await enabled(page, 's1')).toBe(true);
  await expect(button(page, '1 contradiction')).toBeVisible();
});

test('says so when a contradiction is left, and leaves nothing else out', async ({ page }) => {
  await twice(page);
  await explore(page);
  await expect(panel(page).getByRole('list', { name: 'The contradictions' }).getByRole('listitem')).toHaveCount(2);
  await expect(suspects(page)).toHaveCount(4);
  await preview(page, 's1');
  await expect(supposed(page, 's1').getByTestId('outcome')).toContainText('A contradiction remains without s1. There may be another mistake');
  await expect(supposed(page, 's1').getByTestId('outcome')).toContainText('Nothing further has been left out');
  await expect(supposed(page, 's1')).toContainText('s3 and s4 cannot all be true');
  await expect(supposed(page, 's1')).not.toContainText(/s1 (is|was) (right|correct)/);

  await button(page, 'Switch off s1').click();
  expect((await stored(page)).statements.map((s: { enabled: boolean }) => s.enabled)).toEqual([false, true, true, true]);
  await expect(panel(page)).toContainText('s1 is switched off.');
  await expect(suspects(page)).toHaveCount(2);
});

test('sends a doubtful reset to where it is edited, and offers no switching off', async ({ page }) => {
  await misfiled(page);
  await explore(page);
  await expect(panel(page)).toContainText('It is not a statement, so it cannot be switched off');
  await expect(suspects(page)).toHaveCount(4);
  await expect(suspects(page).filter({ hasText: 'for Gate shuts' })).toContainText('as filed, it cannot be on that side of the reset');

  await preview(page, 's7');
  const what = supposed(page, 's7');
  await expect(what.getByTestId('outcome')).toContainText('no contradiction is left');
  await expect(what.getByRole('row', { name: /^Door opens/ })).toContainText('Gets a time');
  await expect(what.getByTestId('use')).toContainText('Not in use now, but back in use here: s1, s2 and s4.');
  await expect(what.getByTestId('unanchored')).toContainText('Gate shuts and Cat on the wall');
  await expect(what).toContainText('you can move it instead and keep what it says');
  await shot(what, 'misfiled-without-s7.png');
  await what.getByRole('button', { name: 'Edit s7 instead' }).click();
  const editor = page.getByRole('form', { name: 'Edit s7' });
  await expect(editor.locator('[data-kind]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Edit statement s7')).toBeFocused();
  await pane(page, 'timeline');

  const before = await saved(page);
  await button(page, 'Check the reset of Gate camera at Camera put right').click();
  await expect(button(page, 'Change the reset at Camera put right')).toBeFocused();
  expect(await saved(page)).toBe(before);
});

test('can be opened from the clock whose history is in doubt', async ({ page }) => {
  await misfiled(page);
  await inspect(page, 'Gate camera');
  await button(page, 'See the contradiction it is in').click();
  await explore(page);
  await expect(panel(page)).toBeFocused();
  await button(panel(page), 'Close').click();
  await expect(panel(page)).toHaveCount(0);
  await expect(contradictions(page)).toBeFocused();
});

test('will not apply a preview over another tab’s change', async ({ page, context }) => {
  await teapot(page);
  await preview(page, 's1');
  const other = await context.newPage();
  await other.goto('/');
  await addEvent(other, 'From the other tab');

  const banner = page.getByRole('alert', { name: 'Changed in another tab' });
  await expect(banner).toBeVisible();
  await button(page, 'Switch off s1').click();
  await expect(supposed(page, 's1').getByRole('alert')).toContainText('Not switched off: this case changed in another tab');
  expect(await enabled(page, 's1')).toBe(true);
  expect((await stored(page)).events).toHaveLength(4);

  await banner.getByRole('button', { name: 'Load the newer version' }).click();
  await expect(banner).toHaveCount(0);
  await expect(supposed(page, 's1').getByRole('alert')).toHaveCount(0);
  await button(page, 'Switch off s1').click();
  expect(await enabled(page, 's1')).toBe(false);
  expect((await stored(page)).events).toHaveLength(4);
});

test('works from the keyboard', async ({ page }) => {
  await sample(page, /missing teapot/);
  await tabTo(page, button(page, 'See what is in question, and why'));
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeFocused();
  await tabTo(page, button(page, 'What if s2?'));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'What would change without s2' })).toBeFocused();
  await tabTo(page, button(page, 'Stop supposing'));
  await page.keyboard.press('Enter');
  await expect(button(page, 'What if s2?')).toBeFocused();
});

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await misfiled(page);
  await explore(page);
  await preview(page, 's2');
  await expect(supposed(page, 's2').getByRole('row', { name: /^Van leaves/ })).toContainText('Has no time now');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  for (const target of await supposed(page, 's2').getByRole('button').all()) {
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(24);
  }
  await shot(supposed(page, 's2'), 'phone-without-s2.png');
});

test('says that times rest on what is left, and that a clock may be what is wrong', async ({ page }) => {
  await expect(page.getByText('If someone is wrong, the real time may not be among them.')).toBeVisible();
  // Every statement here is true: the clock lost three minutes a day, and nothing says so.
  const said = (id: string, description: string, relation: object) => ({ id, description, relation, enabled: true, origin: 'user' });
  const day6 = 5 * 1440;
  await openFile(page, JSON.stringify({
    format: 'whenabouts',
    version: 2,
    events: [{ id: 'e1', name: 'Door opens' }],
    clocks: [{ id: 'c1', name: 'Kitchen clock' }],
    statements: [
      said('s1', 'Right at noon on day 1', { kind: 'calibration', clock: 'c1', shown: 720, early: 0, late: 1, min: 720, max: 720 }),
      said('s2', 'Showed 11:45 as the door opened', { kind: 'reading', event: 'e1', clock: 'c1', shown: day6 + 705, early: 0, late: 1 }),
      said('s3', 'The door opened at noon', { kind: 'at', event: 'e1', time: day6 + 720 }),
    ],
  }));

  const contradiction = contradictions(page);
  await expect(contradiction).toContainText('This also assumes that Kitchen clock did not drift or get reset beyond what is said under Clocks.');
  await expect(contradiction).toContainText('Times still shown for other events rest on the statements in use');
  await explore(page);
  await preview(page, 's3');
  await expect(supposed(page, 's3').getByTestId('outcome')).toContainText('If one of those is wrong, they can rule out the true time.');
});

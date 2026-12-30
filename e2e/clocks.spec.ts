import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  a,
  about,
  addClock,
  addEvent,
  button,
  choose,
  compose,
  edit,
  expectTimes,
  explain,
  failOnPageErrors,
  inspect,
  list,
  openFile,
  pane,
  redo,
  region,
  saveFile,
  shot,
  stored,
  switchOff,
  tab,
  undo,
  why,
} from './helpers';

failOnPageErrors();

const save = (page: Page) => region(page, 'Add statement').getByRole('button', { name: 'Add statement' }).click();

async function addReading(page: Page, clock: string, event: string, shown: string) {
  const add = await compose(page);
  await choose(add, 'reading');
  await list(add, 'Clock').selectOption({ label: clock });
  await a(add).selectOption({ label: event });
  await add.getByLabel('Shown time').fill(shown);
  await save(page);
}

async function addOffset(page: Page, clock: string, from: number, to: number, way: 'fast' | 'slow') {
  const add = await compose(page);
  await choose(add, 'offset');
  await list(add, 'Clock').selectOption({ label: clock });
  await list(add, 'How far out').selectOption('between');
  await add.getByLabel('Minutes', { exact: true }).fill(String(from));
  await list(add, 'Fast or slow').selectOption(way);
  await add.getByLabel('And minutes').fill(String(to));
  await list(add, 'And fast or slow').selectOption(way);
  await save(page);
}

async function addCalibration(page: Page, clock: string, shown: string, from: string, to: string) {
  const add = await compose(page);
  await choose(add, 'calibration');
  await list(add, 'Clock').selectOption({ label: clock });
  await add.getByLabel('Shown time').fill(shown);
  await add.getByLabel('From time').fill(from);
  await add.getByLabel('To time').fill(to);
  await save(page);
}

/** A fast camera that saw two things and a slow server that saw one of them. */
async function twoClocks(page: Page) {
  await addEvent(page, 'Door');
  await addEvent(page, 'Van');
  await addClock(page, 'Camera');
  await addClock(page, 'Server');
  await addOffset(page, 'Camera', 8, 12, 'fast');
  await addReading(page, 'Camera', 'Door', '21:14');
  await addReading(page, 'Camera', 'Van', '21:20');
  await addOffset(page, 'Server', 2, 5, 'slow');
  await addReading(page, 'Server', 'Door', '21:02');
}

test('builds a clock, applies its correction the right way round and shows what it rests on', async ({ page }) => {
  await addEvent(page, 'Door');
  await addClock(page, 'Camera');
  await expect(await tab(page, 'Clocks')).toContainText('Error not known');
  await expect(await tab(page, 'Clocks')).toContainText('0 readings');

  await addReading(page, 'Camera', 'Door', '21:14');
  await expectTimes(page, 'Door', 'no known clock time');
  await expect(page.getByTestId('window-e1')).toHaveText('Camera showed Day 1 21:14, but its error is not known');

  const add = await compose(page);
  await choose(add, 'offset');
  await list(add, 'Clock').selectOption({ label: 'Camera' });
  await add.getByLabel('Minutes', { exact: true }).fill('8');
  await add.getByLabel('And minutes').fill('12');
  await expect(add.getByTestId('preview')).toContainText('Camera is 8 min to 12 min fast');
  await expect(add.getByTestId('worked')).toHaveText(
    'So when Camera reads Day 1 21:14, the true time is Day 1 21:02 to Day 1 21:06.',
  );
  await save(page);

  // A display without seconds covers the whole of that minute.
  await expectTimes(page, 'Door', 'Day 1 21:02 to Day 1 21:07');

  await inspect(page, 'Camera');
  const camera = about(page, 'Camera');
  await expect(camera.getByTestId('stated')).toContainText('8 min to 12 min fast');
  await expect(camera.getByTestId('correction')).toHaveText('−12 min to −8 min');
  await expect(camera).toContainText('This assumes one constant error');
  await expect(camera).toContainText('not checked facts');
  await expect(camera.getByRole('row', { name: /Door/ })).toContainText('Day 1 21:14');
  await expect(camera.getByRole('row', { name: /Door/ })).toContainText('Day 1 21:02 to Day 1 21:07');
  await expect(camera.getByTestId('depends')).toHaveText('Possible times that rest on this clock: Door.');

  await explain(page, 'Door');
  await expect(why(page)).toContainText('Why Door is Day 1 21:02 to Day 1 21:07');
  await button(why(page), 'Show the sums').click();
  await expect(why(page)).toContainText('Camera showed Day 1 21:14');
  await expect(why(page)).toContainText('Assumes Camera was wrong by the same amount throughout.');
  await expect(why(page)).toContainText('Camera is at least 8 min fast');
  await shot(page, 'clock-inspector.png', { fullPage: true });

  await page.reload();
  await expectTimes(page, 'Door', 'Day 1 21:02 to Day 1 21:07');
});

test('sets aside a clock that contradicts itself and keeps what the other one says', async ({ page }) => {
  await twoClocks(page);
  await expectTimes(page, 'Door', 'Day 1 21:04 to Day 1 21:07');
  await expectTimes(page, 'Van', 'Day 1 21:09 to Day 1 21:13');

  await addCalibration(page, 'Camera', '18:25', '18:00', '18:01');

  const problems = region(page, 'Contradictions');
  await expect(page.getByTestId('receipt')).toContainText('s6 is saved, but the statements about Camera disagree, so none of them is in use:');
  await pane(page, 'timeline');
  await expect(problems.getByRole('group', { name: 'The statements about Camera disagree' })).toContainText('none of them is in use');
  await expect(problems).toContainText('Nothing shown for Door, Van comes from Camera.');
  await expectTimes(page, 'Door', 'Day 1 21:04 to Day 1 21:08');
  await expectTimes(page, 'Door', 'Camera is not in use: its statements disagree');
  await expectTimes(page, 'Van', 'no known clock time');
  await expect(await tab(page, 'Clocks')).toContainText('Its statements disagree');
  await expect(await tab(page, 'Clocks')).toContainText('2 readings, not in use');
  await expect(region(page, 'Timeline')).toContainText('nothing drawn for Door, Van comes from it');
  await expect(await tab(page, 'Statements')).toContainText('Not in use: its clock’s statements disagree');

  await inspect(page, 'Camera');
  await expect(about(page, 'Camera')).toContainText('The statements about Camera disagree');
  await expect(about(page, 'Camera')).toContainText('Get nothing from this clock: Door, Van.');
  await expect(about(page, 'Camera').getByTestId('correction')).toHaveCount(0);
  await shot(page, 'inconsistent-clock.png', { fullPage: true });

  // Every statement is still there.
  expect((await stored(page)).statements).toHaveLength(6);

  await button(about(page, 'Camera'), 'See the contradiction it is in').click();
  await switchOff(page, 's6');
  await expect(problems).toHaveCount(0);
  await expectTimes(page, 'Door', 'Day 1 21:04 to Day 1 21:07');
  await expectTimes(page, 'Van', 'Day 1 21:09 to Day 1 21:13');

  await undo(page).click();
  await button(page, '1 contradiction').click();
  await expect(problems).toBeVisible();
  await redo(page).click();
  await expect(problems).toHaveCount(0);
  await expect(page.getByRole('banner')).toContainText('Everything fits');
});

test('lets a clock statement be corrected where it stands', async ({ page }) => {
  await twoClocks(page);
  await addOffset(page, 'Camera', 20, 25, 'fast');
  await expect(region(page, 'Contradictions')).toContainText('The statements about Camera disagree');

  const editor = await edit(page, 's6');
  await editor.getByLabel('Minutes', { exact: true }).fill('9');
  await editor.getByLabel('And minutes').fill('10');
  await expect(editor).toContainText('Saving this resolves the contradiction.');
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect(region(page, 'Contradictions')).toHaveCount(0);
  await expect(region(page, 'Statements')).toContainText('Camera is 9 min to 10 min fast');
  await expect(await tab(page, 'Clocks')).toContainText('9 min to 10 min fast');
  await expect(await tab(page, 'Clocks')).toContainText('2 readings');
});

test('renames and deletes a clock as single steps', async ({ page }) => {
  await twoClocks(page);
  const original = await stored(page);

  await tab(page, 'Clocks');
  await page.getByRole('button', { name: 'Rename clock Camera' }).click();
  const rename = page.getByRole('form', { name: 'Rename Camera' });
  await rename.getByLabel('New name').fill('server');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(rename).toContainText('There is already a clock called');
  await rename.getByLabel('New name').fill('Porch camera');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Rename clock Porch camera' })).toBeFocused();
  await expect(await tab(page, 'Statements')).toContainText('Porch camera showed Day 1 21:14 for Door');
  await tab(page, 'Clocks');

  await page.getByRole('button', { name: 'Delete clock Porch camera' }).click();
  expect((await stored(page)).statements).toHaveLength(2);
  await expectTimes(page, 'Van', 'no known clock time');
  await undo(page).click();
  await undo(page).click();
  expect(await stored(page)).toEqual(original);
});

test('keeps clocks through export and import, and still opens a file without them', async ({ page }) => {
  await twoClocks(page);
  const exported = readFileSync(await (await saveFile(page)).path(), 'utf8');
  const file = JSON.parse(exported);
  expect(file.version).toBe(2);
  expect(file.clocks).toEqual([
    { id: 'c1', name: 'Camera' },
    { id: 'c2', name: 'Server' },
  ]);

  const old = readFileSync(new URL('../tests/fixtures/v1-case.json', import.meta.url), 'utf8');
  await openFile(page, old);
  await expect((await tab(page, 'Clocks')).getByRole('listitem')).toHaveCount(0);
  expect(await stored(page)).toEqual(JSON.parse(old));

  await openFile(page, exported);
  await expectTimes(page, 'Door', 'Day 1 21:04 to Day 1 21:07');
  expect(await stored(page)).toEqual(file);
});

test('says plainly what a clock statement still needs', async ({ page }) => {
  await addEvent(page, 'Door');
  const add = await compose(page);
  await choose(add, 'reading');
  await expect(add).toContainText('No clocks yet. Choose “New clock…” to name one');
  await save(page);
  await expect(add).toContainText('Choose the clock.');
  await addClock(page, 'Camera');
  await compose(page);
  await list(add, 'Clock').selectOption({ label: 'Camera' });
  await add.getByLabel('Shown time').fill('25:00');
  await save(page);
  await expect(add).toContainText('Time must be HH:MM');
  await expect(add).toContainText('Choose the event.');
});

test('fits a narrow screen with a clock open', async ({ page }) => {
  await twoClocks(page);
  await addCalibration(page, 'Camera', '18:25', '18:00', '18:01');
  await inspect(page, 'Camera');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await shot(page, 'clocks-narrow.png');
});

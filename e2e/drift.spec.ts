import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  about,
  button,
  choose,
  compose,
  contradictions,
  edit,
  expectTimes,
  explain,
  failOnPageErrors,
  inspect,
  list,
  newCase,
  openFile,
  pane,
  region,
  sample,
  saveFile,
  shot,
  stored,
  switchOff,
  tab,
  tabTo,
  undo,
  use,
  why,
} from './helpers';

failOnPageErrors();

const drift = (page: Page, clock: string) => page.getByRole('form', { name: `Drift of ${clock}` });

const DAY = 1440;
type Case = { clocks: unknown[]; events: { id: string; name: string }[]; relations: object[] };

async function open(page: Page, { clocks, events, relations }: Case) {
  const statements = relations.map((relation, i) => ({ id: `s${i + 1}`, description: `Note ${i + 1}`, relation, enabled: true, origin: 'user' }));
  const text = JSON.stringify({ format: 'whenabouts', version: 3, events, clocks, statements });
  await openFile(page, text);
  await expect(await tab(page, 'Clocks')).toContainText('Camera');
}

const check = (clock: string, day: number, ahead: number) => ({
  kind: 'calibration', clock, shown: day * DAY + 540 + ahead, early: 0, late: 1, min: day * DAY + 540, max: day * DAY + 540,
});
const read = (clock: string, event: string, shown: number) => ({ kind: 'reading', event, clock, shown, early: 0, late: 1 });

test('turns drift on, changes the unit, refuses nonsense and undoes', async ({ page }) => {
  await open(page, {
    clocks: [{ id: 'c1', name: 'Camera' }],
    events: [{ id: 'e1', name: 'Door' }, { id: 'e2', name: 'Van' }],
    relations: [check('c1', 0, 4), read('c1', 'e1', 7 * DAY + 604)],
  });
  await expectTimes(page, 'Door', 'Day 8 09:59 to Day 8 10:01');
  expect((await stored(page)).version).toBe(2);

  await inspect(page, 'Camera');
  await expect(about(page, 'Camera')).toContainText('This assumes one constant error');
  const form = drift(page, 'Camera');
  await form.getByLabel('Its error').selectOption('drifts');
  for (const [text, reason] of [['', /1 or more/], ['1.5', /whole number/], ['0', /1 or more/], ['3601', /an hour a day/]] as const) {
    await form.getByLabel('By at most (seconds)').fill(text);
    await form.getByRole('button', { name: 'Save drift' }).click();
    await expect(form.getByRole('alert')).toContainText(reason);
    await expect(form.getByLabel('By at most (seconds)')).toBeFocused();
  }
  expect((await stored(page)).version).toBe(2);

  await form.getByLabel('By at most (seconds)').fill('60');
  await expect(form).toContainText('1 min in a day and 7 min in a week');
  await form.getByRole('button', { name: 'Save drift' }).click();
  expect((await stored(page)).clocks[0].drift).toEqual({ seconds: 60, per: 'day' });
  expect((await stored(page)).version).toBe(3);
  await expectTimes(page, 'Door', 'Day 8 09:51 to Day 8 10:09');
  await expect(about(page, 'Camera')).toContainText('its error changes by up to 1 min a day');

  await form.getByLabel('In each').selectOption('week');
  await form.getByRole('button', { name: 'Save drift' }).click();
  await expectTimes(page, 'Door', 'Day 8 09:57 to Day 8 10:03');

  await undo(page).click();
  await expect(form.getByLabel('In each')).toHaveValue('day');
  await undo(page).click();
  await expect(form.getByLabel('Its error')).toHaveValue('constant');
  await expectTimes(page, 'Door', 'Day 8 09:59 to Day 8 10:01');
  expect((await stored(page)).version).toBe(2);
});

test('shows the drifting sample, its history and why a window changed', async ({ page }) => {
  await sample(page, /prize marrow/);
  await expect(contradictions(page)).toHaveCount(0);
  await expectTimes(page, 'Van at the gate', 'Day 3 14:14 to Day 3 14:19');
  await expectTimes(page, 'Shed door opens', 'Day 5 06:41 to Day 5 06:44');

  await explain(page, 'Shed door opens');
  await button(why(page), 'Show the sums').click();
  await expect(why(page)).toContainText('Assumes the error of Gate camera changed by up to 30 sec a day, and never jumped.');
  const latest = why(page).getByRole('group', { name: 'Latest limit' });
  await expect(latest).toContainText('Because these 3 statements chain together.');
  await expect(latest).toContainText('Without s9, the latest would be Day 5 06:46.');
  await expect(latest).toContainText('Without s3, the latest would be Day 5 06:47.');
  for (const id of ['s9', 's3']) await expect(why(page).locator('[data-side="latest"]')).toContainText(id);
  await expect(latest).toContainText('Together, with Gate camera drifting up to 30 sec a day');

  await button(latest, 'Switch off s9').click();
  await expect(page.getByTestId('verdict')).toHaveText('Day 5 06:41 to Day 5 06:46');
  await tab(page, 'Statements');
  await use(page, 's9').check();
  await expect(page.getByTestId('changed')).toHaveText('Before the last change (enable s9) it was Day 5 06:41 to Day 5 06:46.');

  await inspect(page, 'Gate camera');
  const history = region(page, 'History of Gate camera');
  await expect(history.getByRole('img')).toBeVisible();
  await expect(history.getByRole('row', { name: /Shed door opens/ })).toContainText('4 min 23 sec to 6 min 58 sec fast');
  await expect(history).toContainText('s1 to s2: it moved on 2 d 5 h 16 min to 2 d 5 h 18 min');
  await expect(history).toContainText('Its error can have changed by up to 1 min 7 sec.');
  await shot(history, 'history.png');
});

test('reads the error at any moment from the keyboard', async ({ page }) => {
  await sample(page, /prize marrow/);
  await inspect(page, 'Gate camera');
  const slider = page.getByRole('slider', { name: 'Look at one moment (true time)' });
  await tabTo(page, slider);
  await page.keyboard.press('Home');
  const start = await slider.getAttribute('aria-valuetext');
  await page.keyboard.press('ArrowRight');
  await expect(slider).not.toHaveAttribute('aria-valuetext', start!);
  await expect(page.getByTestId('error-at')).toContainText('fast');
  await expect(page.getByTestId('error-at')).toContainText('at least that by s1, at most that by s1');
});

test('sets a rate with the keyboard alone and keeps focus where it was', async ({ page }) => {
  await sample(page, /prize marrow/);
  await inspect(page, 'Water meter');
  const form = drift(page, 'Water meter');
  await tabTo(page, form.getByLabel('By at most (seconds)'));
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('90');
  await page.keyboard.press('Enter');
  expect((await stored(page)).clocks[1].drift).toEqual({ seconds: 90, per: 'week' });
  await expect(form.getByLabel('By at most (seconds)')).toBeFocused();
});

test('records an error known at one moment, and edits it', async ({ page }) => {
  await open(page, {
    clocks: [{ id: 'c1', name: 'Camera', drift: { seconds: 60, per: 'day' } }],
    events: [{ id: 'e1', name: 'Door' }],
    relations: [read('c1', 'e1', DAY + 604)],
  });
  const add = await compose(page);
  await choose(add, 'offset');
  await list(add, 'Clock').selectOption({ label: 'Camera' });
  await expect(add).toContainText('its error never leaves this range');
  await add.getByLabel('Minutes', { exact: true }).fill('4');
  await add.getByLabel('And minutes').fill('5');
  await add.getByLabel('This was so').selectOption('moment');
  await add.getByRole('textbox', { name: 'True time' }).fill('09:00');
  await expect(add.getByTestId('preview')).toContainText('Camera was 4 min to 5 min fast at Day 1 09:00');
  await expect(add.getByTestId('worked')).toContainText('Camera showed Day 1 09:04 to Day 1 09:05');
  await add.getByRole('button', { name: 'Add statement' }).click();
  await expectTimes(page, 'Door', 'Day 2 09:57 to Day 2 10:03');

  await expect((await edit(page, 's2')).getByLabel('This was so')).toHaveValue('moment');
  expect((await stored(page)).statements[1].relation).toEqual({ kind: 'offset', clock: 'c1', min: 4, max: 5, at: 540 });
});

test('names a clock that moved further than its rate allows, beside a sound one', async ({ page }) => {
  await open(page, {
    clocks: [
      { id: 'c1', name: 'Camera', drift: { seconds: 30, per: 'day' } },
      { id: 'c2', name: 'Server', drift: { seconds: 5, per: 'day' } },
    ],
    events: [{ id: 'e1', name: 'Door' }, { id: 'e2', name: 'Van' }],
    relations: [check('c1', 0, 4), check('c1', 4, 9), read('c1', 'e1', 2 * DAY + 600), check('c2', 0, 1), read('c2', 'e2', 2 * DAY + 700)],
  });
  const problem = page.getByRole('group', { name: 'The statements about Camera disagree' });
  await button(page, '1 contradiction').click();
  await expect(problem).toContainText('They cannot all be true, so none of them is in use.');
  await expect(problem).toContainText('This assumes Camera drifts up to 30 sec a day.');
  await expect(problem).toContainText('s1');
  await expect(problem).toContainText('Note 2');
  await expect(problem).toContainText('If it may drift faster, change that under Clocks.');
  await expectTimes(page, 'Door', 'Camera is not in use: its statements disagree');
  // 1 to 2 min fast on day 1, and up to 11 sec either way by day 3.
  await expectTimes(page, 'Van', 'Day 3 11:37 to Day 3 11:41');

  await inspect(page, 'Camera');
  await expect(region(page, 'History of Camera')).toHaveCount(0);
  await drift(page, 'Camera').getByLabel('By at most (seconds)').fill('90');
  await drift(page, 'Camera').getByRole('button', { name: 'Save drift' }).click();
  await expect(problem).toHaveCount(0);
  await expectTimes(page, 'Door', 'Day 3');
  await expect(region(page, 'History of Camera')).toBeVisible();
});

test('explains a contradiction between a drifting clock and a known time', async ({ page }) => {
  // 4 to 5 min fast, then 8 to 9 min fast four days later: at least 3 min gained.
  await open(page, {
    clocks: [{ id: 'c1', name: 'Camera', drift: { seconds: 60, per: 'day' } }],
    events: [{ id: 'e1', name: 'Door' }, { id: 'e2', name: 'Van' }],
    relations: [check('c1', 0, 4), { kind: 'at', event: 'e1', time: 4 * DAY + 540 }, read('c1', 'e1', 4 * DAY + 548)],
  });
  await inspect(page, 'Camera');
  const problem = contradictions(page);
  await expect(problem).toHaveCount(0);
  await drift(page, 'Camera').getByLabel('By at most (seconds)').fill('10');
  await drift(page, 'Camera').getByRole('button', { name: 'Save drift' }).click();
  await expect(page.getByRole('banner')).toContainText('This created a contradiction.');
  await expect(about(page, 'Camera')).toContainText('Camera drifts up to 10 sec a day');
  await button(about(page, 'Camera'), 'See the contradiction it is in').click();
  await expect(problem).toContainText('introduced this');
  await problem.getByText('Switch one off without looking first').click();
  for (const id of ['s1', 's2', 's3']) await expect(button(problem, `Switch off ${id}`)).toBeVisible();
  await inspect(page, 'Camera');
  await expect(about(page, 'Camera')).toContainText('No answer: its group has a contradiction.');
});

test('says when readings miss by too little to be a contradiction', async ({ page }) => {
  await sample(page, /prize marrow/);
  await inspect(page, 'Gate camera');
  await drift(page, 'Gate camera').getByLabel('By at most (seconds)').fill('5');
  await drift(page, 'Gate camera').getByRole('button', { name: 'Save drift' }).click();
  await expect(contradictions(page)).toHaveCount(0);
  await expect(page.getByTestId('misses')).toContainText('They miss by 25 sec');
  await expect(await tab(page, 'Clocks')).toContainText('Drifts up to 5 sec a day, but its readings do not quite fit');
  await pane(page, 'timeline');
  await expect(region(page, 'History of Gate camera').getByRole('img')).toHaveCount(0);
});

test('says what is not known of a clock that nothing ties to the true time', async ({ page }) => {
  await open(page, {
    clocks: [{ id: 'c1', name: 'Camera', drift: { seconds: 60, per: 'day' } }],
    events: [{ id: 'e1', name: 'Door' }, { id: 'e2', name: 'Van' }],
    relations: [read('c1', 'e1', 600), read('c1', 'e2', 600 + DAY)],
  });
  await expect(page.getByTestId('window-e2')).toHaveText('+23 h 58 min to +24 h 3 min');
  await inspect(page, 'Camera');
  const history = region(page, 'History of Camera');
  await expect(history).toContainText('Nothing ties Camera to the true time');
  await expect(history.getByRole('img')).toHaveCount(0);
  await expect(history).toContainText('so 23 h 58 min to 1 d 3 min truly passed');
});

test('keeps drift through a reload, an export and an import', async ({ page }) => {
  await sample(page, /prize marrow/);
  const original = await stored(page);
  await page.reload();
  expect(await stored(page)).toEqual(original);
  const text = readFileSync(await (await saveFile(page)).path(), 'utf8');
  await newCase(page);
  await openFile(page, text);
  expect(await stored(page)).toEqual(original);
  await expectTimes(page, 'Shed door opens', 'Day 5 06:41 to Day 5 06:44');
});

test('fits a phone without scrolling the page sideways', async ({ page }) => {
  for (const width of [320, 390, 820]) {
    await page.setViewportSize({ width, height: 844 });
    if (width === 320) {
      await sample(page, /prize marrow/);
      await inspect(page, 'Gate camera');
    }
    const history = region(page, 'History of Gate camera');
    await expect(history.getByRole('img')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    const [chart, panel] = [(await history.getByRole('img').boundingBox())!, (await history.boundingBox())!];
    expect(chart.width).toBeLessThanOrEqual(panel.width + 1);
    await shot(history, `history-${width}.png`);
  }
});

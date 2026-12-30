import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  a,
  about,
  button,
  choose,
  compose,
  expectNotTimes,
  expectTimes,
  failOnPageErrors,
  inspect,
  list,
  newCase,
  openFile,
  pane,
  pick,
  redo,
  region,
  saveFile,
  shot,
  stored,
  tab,
  tabTo,
  undo,
} from './helpers';

failOnPageErrors();


const at = (day: number, hours: number, minutes: number) => (day - 1) * 1440 + hours * 60 + minutes;
const read = (event: string, shown: number, more: object = {}) => ({ kind: 'reading', event, clock: 'c1', shown, early: 0, late: 1, ...more });

/** A camera checked on the first morning, which saw a door, a van and a gate. */
const RELATIONS = [
  { kind: 'calibration', clock: 'c1', shown: at(1, 9, 8), early: 0, late: 1, min: at(1, 9, 0), max: at(1, 9, 0) },
  read('e1', at(3, 12, 0)),
  read('e2', at(3, 14, 0)),
  read('e3', at(6, 10, 0)),
];

async function load(page: Page, text: string) {
  await openFile(page, text);
  await expect(await tab(page, 'Clocks')).toContainText('Camera');
}

async function camera(page: Page) {
  const events = [{ id: 'e1', name: 'Door' }, { id: 'e2', name: 'Van' }, { id: 'e3', name: 'Gate' }];
  const statements = RELATIONS.map((relation, i) => ({ id: `s${i + 1}`, description: `Note ${i + 1}`, relation, enabled: true, origin: 'user', typed: true }));
  await load(page, JSON.stringify({ format: 'whenabouts', version: 2, events, clocks: [{ id: 'c1', name: 'Camera' }], statements }));
  await inspect(page, 'Camera');
}

const resetForm = (page: Page) => page.getByRole('form', { name: /^(Reset or put right|Change the reset)/ });
const moment = (page: Page, name: RegExp | string) => resetForm(page).getByRole('group', { name, exact: typeof name === 'string' });
const side = (page: Page, id: string, answer: string) =>
  resetForm(page).getByRole('radiogroup', { name: `Side of ${id}` }).getByRole('radio', { name: answer, exact: true });

/** The camera was put right from a good source on the third day, at a time not noted closely. */
async function putRight(page: Page, sides: Record<string, string> = { s2: 'before', s3: 'after', s4: 'after' }) {
  await button(page, 'It was reset or put right').click();
  await resetForm(page).getByRole('radio', { name: /can be trusted/ }).check();
  await resetForm(page).getByLabel('When it happened, in true time').selectOption('between');
  for (const [name, time] of [['From', '09:00'], ['Until', '17:00']] as const) {
    await moment(page, name).getByLabel('Day').fill('3');
    await moment(page, name).getByLabel('Time').fill(time);
  }
  await resetForm(page).getByLabel('Right afterwards to within (minutes)').fill('1');
  for (const [id, answer] of Object.entries(sides)) await side(page, id, answer).check();
  await resetForm(page).getByRole('button', { name: 'Save the reset' }).click();
  await expect(resetForm(page)).toHaveCount(0);
}

const part = (page: Page, name: string) => region(page, name);
const BEFORE = 'Camera before “Camera put right”';
const AFTER = 'Camera after “Camera put right”';

test('records a reset, shows each part by itself, and undoes it', async ({ page }) => {
  await camera(page);
  // Checked once and taken to be out by the same amount, the camera dates all three.
  await expectTimes(page, 'Gate', 'Day 6 09:51 to Day 6 09:53');

  await button(page, 'It was reset or put right').click();
  await expect(resetForm(page).getByTestId('reset-preview')).toContainText('When it happened is not known.');
  await expect(resetForm(page).getByTestId('reset-preview')).toContainText('It does not say how far out Camera was before.');
  // Nothing is filled in for a side that nothing settles.
  for (const id of ['s1', 's2', 's3', 's4']) await expect(side(page, id, 'not sure')).toBeChecked();
  await resetForm(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(button(page, 'It was reset or put right')).toBeFocused();

  await putRight(page);
  expect(await stored(page)).toMatchObject({ version: 4, clocks: [{ id: 'c1', resets: [{ id: 'r1', event: 'e4' }] }] });
  await expect(await tab(page, 'Events')).toContainText('reset of Camera');
  await expect(button(page, 'Delete event Camera put right')).toBeDisabled();
  await expect(await tab(page, 'Clocks')).toContainText('Reset once');
  await pane(page, 'timeline');
  await expectTimes(page, 'Door', 'Day 3 11:51 to Day 3 11:53');
  await expectTimes(page, 'Van', 'Day 3 13:59 to Day 3 14:02');
  await expectTimes(page, 'Gate', 'Day 6 09:59 to Day 6 10:02');

  await expect(part(page, BEFORE).getByTestId('part-error')).toContainText('8 min to 9 min fast');
  await expect(part(page, BEFORE).getByRole('row', { name: /^Door/ })).toContainText('Day 3 11:51');
  await expect(part(page, AFTER).getByTestId('part-error')).toContainText('between 1 min slow and 1 min fast');
  await expect(part(page, AFTER).getByRole('row', { name: /^Gate/ })).toBeVisible();
  const reset = region(page, 'Reset at Camera put right');
  await expect(reset.getByTestId('reset-time')).toContainText('Day 3 11:51');
  await expect(reset.getByTestId('jump')).toContainText('went back by');
  await expect(reset).toContainText('Just before, it showed');
  await expect(reset).toContainText('not said');
  await expect(about(page, 'Camera').locator('[data-testid^="lane-"]')).toHaveCount(2);
  await expect(about(page, 'Camera').getByTestId('mark-r1')).toHaveCount(1);
  await expect(page.locator('#row-e4')).toContainText('Camera was reset at this moment.');
  await shot(about(page, 'Camera'), 'reset-history.png');

  await undo(page).click();
  expect((await stored(page)).version).toBe(2);
  await expectTimes(page, 'Gate', 'Day 6 09:51 to Day 6 09:53');
  await expect(part(page, BEFORE)).toHaveCount(0);
  await redo(page).click();
  await expectTimes(page, 'Gate', 'Day 6 09:59 to Day 6 10:02');
});

test('says what is wrong in the form and saves nothing', async ({ page }) => {
  await camera(page);
  await button(page, 'It was reset or put right').click();
  await resetForm(page).getByRole('radio', { name: /can be trusted/ }).check();
  await resetForm(page).getByLabel('When it happened, in true time').selectOption('exactly');
  await resetForm(page).getByRole('button', { name: 'Save the reset' }).click();
  await expect(resetForm(page).getByRole('alert')).toContainText('When it happened');
  await expect(resetForm(page).getByRole('alert')).toContainText('Right afterwards');
  await expect(moment(page, 'At').getByLabel('Time')).toBeFocused();
  await resetForm(page).getByRole('textbox', { name: 'Name of the new event' }).fill('door');
  await resetForm(page).getByLabel('When it happened, in true time').selectOption('unknown');
  await resetForm(page).getByLabel('Right afterwards to within (minutes)').fill('0');
  await resetForm(page).getByRole('button', { name: 'Save the reset' }).click();
  await expect(resetForm(page).getByRole('alert')).toContainText('already an event');
  expect((await stored(page)).version).toBe(2);
});

test('keeps what is not placed, unused, until it is placed', async ({ page }) => {
  await camera(page);
  await putRight(page, { s2: 'before', s3: 'after' });
  const loose = region(page, 'Not placed, so not in use');
  await expect(loose).toContainText('Note 4');
  await expect(await tab(page, 'Clocks')).toContainText('1 not placed');
  await pane(page, 'timeline');
  await expectNotTimes(page, 'Gate', 'Day 6');
  await shot(about(page, 'Camera'), 'reset-unplaced.png');
  await loose.getByLabel('Place s4').selectOption({ label: AFTER });
  await expect(loose).toHaveCount(0);
  await expectTimes(page, 'Gate', 'Day 6 09:59 to Day 6 10:02');
});

test('changes a reset, and shows what removing it would do before doing it', async ({ page }) => {
  await camera(page);
  await putRight(page);
  await button(page, 'Change the reset at Camera put right').click();
  await expect(resetForm(page).getByLabel('When it happened, in true time')).toHaveValue('between');
  await expect(moment(page, 'Until').getByLabel('Time')).toHaveValue('17:00');
  await resetForm(page).getByLabel('Right afterwards to within (minutes)').fill('4');
  await resetForm(page).getByLabel('Why (optional)').fill('Set from the radio');
  await resetForm(page).getByRole('button', { name: 'Save changes' }).click();
  await expectTimes(page, 'Gate', 'Day 6 09:56 to Day 6 10:05');
  await expect(region(page, 'Reset at Camera put right')).toContainText('Set from the radio');
  await undo(page).click();
  await expectTimes(page, 'Gate', 'Day 6 09:59 to Day 6 10:02');

  const remove = button(page, 'Remove the reset at Camera put right');
  await remove.click();
  const preview = region(page, 'Reset at Camera put right').getByRole('group', { name: 'Removing this reset would:' });
  await expect(preview).toContainText('move s3, s4 into the part before');
  await expect(preview).toContainText('delete what described the reset itself: s6');
  await expect(preview).toContainText('change the possible time of');
  await shot(about(page, 'Camera'), 'reset-remove.png');
  await preview.getByRole('button', { name: 'Keep it' }).click();
  await expect(remove).toBeFocused();
  expect((await stored(page)).version).toBe(4);

  await remove.click();
  await preview.getByRole('button', { name: 'Remove the reset', exact: true }).click();
  await expect(part(page, BEFORE)).toHaveCount(0);
  await expectTimes(page, 'Gate', 'Day 6 09:51 to Day 6 09:53');
  expect((await stored(page)).clocks[0]).toEqual({ id: 'c1', name: 'Camera' });
  await undo(page).click();
  await expect(part(page, AFTER)).toBeVisible();
  await expectTimes(page, 'Gate', 'Day 6 09:59 to Day 6 10:02');
});

test('confines a contradiction to the part it is in', async ({ page }) => {
  await camera(page);
  await putRight(page);
  const form = await compose(page);
  await choose(form, 'offset');
  await list(form, 'Clock').selectOption('c1');
  await form.getByRole('combobox', { name: 'Part of its history' }).selectOption({ label: AFTER });
  await form.getByRole('textbox', { name: 'Minutes', exact: true }).fill('20');
  await form.getByRole('textbox', { name: 'And minutes', exact: true }).fill('20');
  await form.getByRole('button', { name: 'Add statement' }).click();

  await button(page, '1 contradiction').click();
  await expect(region(page, 'Contradictions')).toContainText('What is said of the other parts of Camera’s history is still in use.');
  await inspect(page, 'Camera');
  await expect(part(page, AFTER).getByTestId('part-error')).toContainText('Its own statements disagree');
  await expect(part(page, BEFORE).getByTestId('part-error')).toContainText('8 min to 9 min fast');
  await expectTimes(page, 'Door', 'Day 3 11:51 to Day 3 11:53');
  await expectNotTimes(page, 'Gate', 'Day 6');
  await expect(await tab(page, 'Clocks')).toContainText('one part’s statements disagree');
  await shot(page, 'reset-inconsistent-part.png', { fullPage: true });
});

test('explains a reset that does not fit and leaves what could be the cause unused', async ({ page }) => {
  await camera(page);
  // The gate, three days later, is filed before the camera was put right.
  await putRight(page, { s2: 'before', s3: 'after', s4: 'before' });
  await button(page, '1 contradiction').click();
  const clash = page.getByRole('group', { name: 'A reset does not fit' });
  await expect(clash).toContainText('What is filed as before the reset of Camera');
  await expect(clash).toContainText('It is not known what is wrong.');
  await expect(clash).toContainText(/Not in use: .*s4/);
  await expectNotTimes(page, 'Gate', 'Day 6');
  await tab(page, 'Statements');
  await expect(page.getByText('it may be why something about a reset does not fit').first()).toBeVisible();
  await pane(page, 'timeline');
  await shot(clash, 'reset-does-not-fit.png');

  await undo(page).click();
  await expect(clash).toHaveCount(0);
});

test('warns before one event is read in two parts of a clock', async ({ page }) => {
  await camera(page);
  await putRight(page);
  const form = await compose(page);
  await choose(form, 'reading');
  await list(form, 'Clock').selectOption('c1');
  await form.getByRole('combobox', { name: 'Part of its history' }).selectOption({ label: AFTER });
  await a(form).selectOption('e1');
  await form.getByRole('textbox', { name: 'Shown day' }).fill('3');
  await form.getByRole('textbox', { name: 'Shown time' }).fill('12:00');
  const warning = form.getByText('already has a reading of this event in another part');
  await expect(warning).toBeVisible();
  await form.getByRole('combobox', { name: 'Part of its history' }).selectOption({ label: BEFORE });
  await expect(warning).toHaveCount(0);
  // Both sides of the reset itself may be read.
  await a(form).selectOption('e4');
  await form.getByRole('button', { name: 'Add statement' }).click();
  await compose(page);
  await choose(form, 'reading');
  await list(form, 'Clock').selectOption('c1');
  await form.getByRole('combobox', { name: 'Part of its history' }).selectOption({ label: AFTER });
  await a(form).selectOption('e4');
  await expect(warning).toHaveCount(0);
});

test('gives each part its own drift', async ({ page }) => {
  await camera(page);
  await putRight(page);
  const drift = page.getByRole('form', { name: `Drift of ${AFTER}` });
  await drift.getByLabel('Its error').selectOption('drifts');
  await drift.getByLabel('By at most (seconds)').fill('60');
  await drift.getByRole('button', { name: 'Save drift' }).click();
  expect((await stored(page)).clocks[0].resets[0].drift).toEqual({ seconds: 60, per: 'day' });
  await expect(part(page, AFTER).getByTestId('part-error')).toContainText('drifts up to 1 min a day');
  await expect(part(page, BEFORE).getByTestId('part-error')).toContainText('8 min to 9 min fast');
  // Counted from the earliest the reset is stated to have been, three days and an hour before.
  await expectTimes(page, 'Gate', 'Day 6 09:55 to Day 6 10:06');
  await expectTimes(page, 'Door', 'Day 3 11:51 to Day 3 11:53');
});

test('exports a reset case and reads it back the same', async ({ page }) => {
  await camera(page);
  await putRight(page);
  const saved = await stored(page);
  const text = readFileSync(await (await saveFile(page)).path(), 'utf8');
  expect(JSON.parse(text)).toEqual(saved);
  await newCase(page);
  await load(page, text);
  expect(await stored(page)).toEqual(saved);
  await page.reload();
  expect(await stored(page)).toEqual(saved);
  await expectTimes(page, 'Gate', 'Day 6 09:59 to Day 6 10:02');
});

test('will not let a tab that is behind change a reset', async ({ page, context }) => {
  await camera(page);
  const other = await context.newPage();
  await other.goto('/');
  await inspect(other, 'Camera');
  await putRight(page);
  await expect(other.getByRole('alert').filter({ hasText: 'another tab' })).toBeVisible();
  await button(other, 'It was reset or put right').click();
  await resetForm(other).getByRole('button', { name: 'Save the reset' }).click();
  await expect(resetForm(other).getByRole('alert')).toContainText('another tab');
  expect((await stored(page)).clocks[0].resets).toHaveLength(1);
});

test('can be worked from the keyboard alone', async ({ page }) => {
  await camera(page);
  const open = button(page, 'It was reset or put right');
  await tabTo(page, open);
  await page.keyboard.press('Enter');
  const event = resetForm(page).getByLabel('The moment it happened');
  await expect(event).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await page.keyboard.press('Enter');

  const when = resetForm(page).getByLabel('When it happened, in true time');
  await tabTo(page, when);
  await pick(page, when, 'Exactly');
  const day = moment(page, 'At').getByLabel('Day');
  await tabTo(page, day);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('3');
  await tabTo(page, moment(page, 'At').getByLabel('Time'));
  await page.keyboard.type('12:00');
  // Three events that other evidence cannot date, so each is chosen by hand.
  for (const [id, answer] of [['s2', 'before'], ['s3', 'after']] as const) {
    await tabTo(page, resetForm(page).getByRole('radiogroup', { name: `Side of ${id}` }).getByRole('radio', { checked: true }));
    for (let i = 0; i < 3 && !(await side(page, id, answer).isChecked()); i++) await page.keyboard.press('ArrowUp');
    await expect(side(page, id, answer)).toBeChecked();
  }
  await page.keyboard.press('Enter');
  await expect(resetForm(page)).toHaveCount(0);
  expect((await stored(page)).version).toBe(4);

  const change = button(page, 'Change the reset at Camera put right');
  await tabTo(page, change);
  await page.keyboard.press('Enter');
  await expect(resetForm(page).getByLabel('When it happened, in true time')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(change).toBeFocused();
});

for (const width of [320, 390, 768, 1200]) {
  test(`fits ${width}px without sideways scrolling, with a reset history and its form`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await camera(page);
    await putRight(page, { s2: 'before', s3: 'after' });
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await fits()).toBe(true);
    await shot(about(page, 'Camera'), `reset-${width}.png`);
    await button(page, 'Add another reset').click();
    expect(await fits()).toBe(true);
    await shot(resetForm(page), `reset-form-${width}.png`);
  });
}

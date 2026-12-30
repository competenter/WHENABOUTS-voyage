import { expect, test, type Page } from '@playwright/test';
import {
  a,
  b,
  button,
  caseMenu,
  choose,
  clock,
  contradictions,
  dialog,
  dragTo,
  edit,
  expectNoRow,
  expectTimes,
  explain,
  failOnPageErrors,
  grip,
  least,
  most,
  newCase,
  pane,
  redo,
  sample,
  stored,
  tab,
  timeline,
  undo,
  use,
  why,
} from './helpers';

failOnPageErrors();

const statements = (page: Page) => page.getByRole('region', { name: 'Statements' });

test('edits both ends of an interval and recalculates at once', async ({ page }) => {
  await sample(page, /lantern festival/);
  const form = await edit(page, 's2');
  await expect(least(form)).toHaveValue('10');
  await least(form).fill('12');
  await most(form).fill('14');
  await form.getByRole('button', { name: 'Save changes' }).click();

  await expect(form).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit statement s2' })).toBeFocused();
  await expectTimes(page, 'Drums start', 'Day 1 18:12 to Day 1 18:14');
  await page.reload();
  await expectTimes(page, 'Drums start', 'Day 1 18:12 to Day 1 18:14');
});

test('changes the type and the events of a statement', async ({ page }) => {
  await sample(page, /lantern festival/);
  const form = await edit(page, 's3');
  await choose(form, 'exactly');
  await a(form).selectOption({ label: 'Gates open' });
  await b(form).selectOption({ label: 'First lantern' });
  await form.getByLabel('Minutes', { exact: true }).fill('22');
  await form.getByRole('button', { name: 'Save changes' }).click();

  await expectTimes(page, 'First lantern', 'exactly Day 1 18:22');
  expect((await stored(page)).statements[2].relation).toEqual({ kind: 'exactly', reference: 'e1', target: 'e3', minutes: 22 });
});

test('keeps the saved statement when an edit is invalid, and Escape abandons it', async ({ page }) => {
  await sample(page, /lantern festival/);
  const original = await stored(page);
  const form = await edit(page, 's2');
  await least(form).fill('50');
  await form.getByRole('button', { name: 'Save changes' }).click();

  await expect(form).toContainText('minimum cannot be larger');
  await expect(form.getByRole('alert')).toContainText('has not changed');
  await expect(least(form)).toHaveValue('50');
  expect(await stored(page)).toEqual(original);

  await least(form).press('Escape');
  await expect(form).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit statement s2' })).toBeFocused();
  expect(await stored(page)).toEqual(original);
});

test('warns before and after an edit causes a contradiction', async ({ page }) => {
  await sample(page, /lantern festival/);
  const form = await edit(page, 's6');
  await most(form).fill('40');
  await expect(form).toContainText('Saving this creates a contradiction between s2, s4, s5, s6.');
  await form.getByRole('button', { name: 'Save changes' }).click();

  const conflict = contradictions(page);
  await pane(page, 'timeline');
  await expect(conflict).toContainText('Your last change (edit s6) introduced this.');
  await expect(conflict).toContainText('They miss by 5 minutes');
  await conflict.getByText('Show the sums').click();
  await expect(conflict).toContainText('0 ≤ −5 min');
  await expect(page.getByRole('banner')).toContainText('This created a contradiction.');
  await expect(timeline(page)).toContainText('No times can be worked out while these statements contradict each other.');

  await conflict.getByRole('button', { name: 'Undo this change' }).click();
  await expect(conflict).toHaveCount(0);
  await expectTimes(page, 'Fireworks', 'Day 1 18:45 to Day 1 19:30');
  await redo(page).click();
  await expect(conflict).toBeVisible();
});

test('says whether an edit would fix a contradiction that is already there', async ({ page }) => {
  await sample(page, /missing teapot/);
  const form = await edit(page, 's3');
  await most(form).fill('25');
  await expect(form).toContainText('After saving, s1, s2, s3 would still contradict each other.');
  await expect(form).not.toContainText('creates a contradiction');
  await most(form).fill('40');
  await expect(form).toContainText('Saving this resolves the contradiction.');
});

test('undoes and redoes several changes with buttons and keyboard', async ({ page }) => {
  await sample(page, /lantern festival/);
  await tab(page, 'Statements');
  await button(page, 'Delete statement s4').click();
  await use(page, 's6').uncheck();
  await tab(page, 'Events');
  await button(page, 'Delete event Drums start').click();
  await tab(page, 'Statements');
  await expectNoRow(page, 'Drums start');

  await undo(page).click();
  await expectTimes(page, 'Drums start', 'Day 1 18:10 to Day 1 18:20');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(use(page, 's6')).toBeChecked();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(statements(page)).toContainText('The first lantern rose 5–15 minutes after the drums');

  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(statements(page)).not.toContainText('The first lantern rose 5–15 minutes after the drums');
  await redo(page).click();
  await redo(page).click();
  await expectNoRow(page, 'Drums start');
  await expect(redo(page)).toBeDisabled();
});

test('leaves the undo shortcut to a text box while typing in it', async ({ page }) => {
  await sample(page, /lantern festival/);
  await tab(page, 'Statements');
  await use(page, 's6').uncheck();
  await tab(page, 'Events');
  await page.locator('#new-event').fill('Encore');
  await page.locator('#new-event').press('ControlOrMeta+z');
  await tab(page, 'Statements');
  await expect(use(page, 's6')).not.toBeChecked();
});

test('undoes and redoes a mouse drag as a single step', async ({ page }) => {
  await sample(page, /lantern festival/);
  const original = await stored(page);
  await dragTo(page, grip(page, 'Drums start'), clock(18, 20));
  await page.getByRole('button', { name: 'Keep this time' }).click();
  const dragged = await stored(page);

  await undo(page).click();
  expect(await stored(page)).toEqual(original);
  await expect(page.getByTestId('window-e2')).toHaveText('Day 1 18:10 to Day 1 18:20');
  await redo(page).click();
  expect(await stored(page)).toEqual(dragged);
  await expect(page.getByTestId('window-e2')).toHaveText('exactly Day 1 18:20');
});

test('does not bring back an abandoned drag when undo restores the same network', async ({ page }) => {
  await sample(page, /lantern festival/);
  await grip(page, 'Drums start').press('ArrowRight');
  await expect(page.getByRole('status')).toBeVisible();
  await tab(page, 'Statements');
  await use(page, 's6').uncheck();
  await expect(page.getByRole('status')).toHaveCount(0);
  await undo(page).click();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('closes an open editor when undo changes its statement', async ({ page }) => {
  await sample(page, /lantern festival/);
  const first = await edit(page, 's2');
  await most(first).fill('25');
  await first.getByRole('button', { name: 'Save changes' }).click();
  const second = await edit(page, 's2');
  await expect(most(second)).toHaveValue('25');
  await undo(page).click();
  await expect(second).toHaveCount(0);
});

test('explains both limits from the timeline and lets a statement be tried out', async ({ page }) => {
  await sample(page, /lantern festival/);
  await explain(page, 'Fireworks');
  await expect(why(page).getByTestId('verdict')).toHaveText('Day 1 18:45 to Day 1 19:30');

  await button(why(page), 'Show the sums').click();
  const earliest = why(page).getByRole('group', { name: 'Earliest limit' });
  await expect(earliest.getByRole('listitem')).toHaveCount(4);
  await expect(earliest).toContainText('Fireworks is at least 30 min after First lantern, so Fireworks is no earlier than Day 1 18:45');
  await expect(earliest).toContainText('Without it, the earliest would be Day 1 18:41.');
  const latest = why(page).getByRole('group', { name: 'Latest limit' });
  await expect(latest.getByRole('listitem')).toHaveCount(2);
  await expect(latest).toContainText('Without it, there would be no latest limit.');
  await expect(why(page).locator('[data-side="earliest"]')).toContainText('s5');
  await expect(why(page).locator('[data-side="latest"]')).toContainText('s6');

  await button(latest, 'Switch off s6').click();
  await expect(why(page).getByTestId('verdict')).toHaveText('Day 1 18:45 or later');
  await expect(latest).toContainText('No chain of statements sets a latest time.');
});

test('selects an event from the keyboard', async ({ page }) => {
  await sample(page, /lantern festival/);
  await expect(timeline(page)).toBeFocused();
  await page.getByRole('button', { name: 'Explain Drums start' }).press('Enter');
  await expect(why(page).getByTestId('verdict')).toHaveText('Day 1 18:10 to Day 1 18:20');
  await page.getByRole('button', { name: 'Explain First lantern' }).press(' ');
  await expect(why(page).getByTestId('verdict')).toHaveText('Day 1 18:15 to Day 1 18:35');
});

test('explains an unanchored event without any clock time', async ({ page }) => {
  await sample(page, /greenhouse/);
  await explain(page, 'Cat spotted');
  await expect(why(page).getByTestId('verdict')).toHaveText('+1 min to +14 min');
  await expect(why(page)).toContainText('No clock time is known');
  await expect(why(page)).not.toContainText(/Day \d/);

  await timeline(page).getByLabel('Measured from').first().selectOption({ label: 'Sprinklers on' });
  await expect(why(page).getByTestId('verdict')).toHaveText('−14 min to −1 min');
  await expect(why(page)).toContainText('measured from Sprinklers on');
});

test('starts a new case, and undo brings the old one back', async ({ page }) => {
  await sample(page, /lantern festival/);
  await newCase(page);
  await undo(page).click();
  await expectTimes(page, 'Fireworks', 'Day 1 18:45 to Day 1 19:30');
});

test('reports a file it cannot import and leaves the case alone', async ({ page }) => {
  await sample(page, /lantern festival/);
  const original = await stored(page);
  await caseMenu(page);
  await page.getByLabel('Open a file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await expect(dialog(page)).toContainText('not valid JSON');
  await expect(dialog(page)).toContainText('Your case has not changed.');
  await button(dialog(page), 'Close').click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await stored(page)).toEqual(original);
});

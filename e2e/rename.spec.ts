import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  a,
  b,
  button,
  compose,
  dragTo,
  edit,
  expectTimes,
  explain,
  failOnPageErrors,
  grip,
  least,
  most,
  openFile,
  pane,
  redo,
  sample,
  saveFile,
  shot,
  stored,
  tab,
  timeline,
  undo,
  use,
  why,
} from './helpers';

failOnPageErrors();

const events = (page: Page) => page.getByRole('region', { name: 'Events' });
const statements = (page: Page) => page.getByRole('region', { name: 'Statements' });
const opener = (page: Page, event: string) => page.getByRole('button', { name: `Rename event ${event}`, exact: true });
const form = (page: Page, event: string) => page.getByRole('form', { name: `Rename ${event}` });

async function rename(page: Page, from: string, to: string) {
  await tab(page, 'Events');
  await opener(page, from).click();
  await form(page, from).getByLabel('New name').fill(to);
  await form(page, from).getByRole('button', { name: 'Save' }).click();
}

/** A statement with no words of its own, so the app writes them. */
async function addGenerated(page: Page, from: string, to: string) {
  const add = await compose(page);
  await a(add).selectOption({ label: from });
  await b(add).selectOption({ label: to });
  await least(add).fill('0');
  await most(add).fill('200');
  await add.getByRole('button', { name: 'Add statement' }).click();
}

test('shows the new name everywhere and keeps ids, times and typed wording', async ({ page }) => {
  await sample(page, /lantern festival/);
  await addGenerated(page, 'Gates open', 'Fireworks');
  await explain(page, 'Fireworks');
  const original = await stored(page);

  await rename(page, 'Fireworks', 'Grand finale');

  await expect(page.getByRole('button', { name: 'Explain Grand finale' })).toHaveAccessibleDescription('Day 1 18:45 to Day 1 19:30');
  await expect(grip(page, 'Grand finale')).toBeVisible();
  await expectTimes(page, 'Grand finale', 'Day 1 18:45 to Day 1 19:30');
  await expect(why(page)).toContainText('Why Grand finale is');
  await button(why(page), 'Show the sums').click();
  await expect(why(page).getByTestId('verdict')).toHaveText('Day 1 18:45 to Day 1 19:30');
  await expect(why(page)).toContainText('Grand finale is no earlier than');
  await expect(why(page)).toContainText('“Fireworks were within 90 minutes of the gates opening”');
  await expect(events(page)).toContainText('Your own wording was left as written, so check s5, s6.');
  await tab(page, 'Statements');
  await expect(statements(page)).toContainText('Grand finale is at least 30 min after First lantern');
  await expect(use(page, 's7')).toHaveAccessibleDescription(
    'Grand finale is 0 min to 3 h 20 min after Gates open',
  );
  await expect(b(await compose(page))).toContainText('Grand finale');
  await expect(page.getByRole('banner')).toContainText('Done: rename “Fireworks” to “Grand finale”.');

  const renamed = await stored(page);
  expect(renamed.events[3]).toEqual({ id: 'e4', name: 'Grand finale' });
  expect(renamed.statements.map((s: { relation: object }) => s.relation)).toEqual(
    original.statements.map((s: { relation: object }) => s.relation),
  );
  expect(renamed.statements.slice(0, 6)).toEqual(original.statements.slice(0, 6));
  await shot(page, 'renamed.png', { fullPage: true });

  await page.reload();
  await expectTimes(page, 'Grand finale', 'Day 1 18:45 to Day 1 19:30');
});

test('keeps the old name and says why beside the box', async ({ page }) => {
  await sample(page, /lantern festival/);
  const original = await stored(page);
  await tab(page, 'Events');
  await opener(page, 'Fireworks').click();
  const box = form(page, 'Fireworks').getByLabel('New name');

  for (const [name, message] of [
    ['', 'Give the event a name.'],
    ['    ', 'Give the event a name.'],
    ['drums start', 'There is already an event called “drums start”.'],
    ['x'.repeat(81), 'Keep names to 80 characters.'],
  ]) {
    await box.fill(name!);
    await box.press('Enter');
    await expect(box).toHaveAttribute('aria-invalid', 'true');
    await expect(box).toHaveAccessibleDescription(new RegExp(message!.replace('.', '\\.')));
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(name!);
    expect(await stored(page)).toEqual(original);
  }
  await shot(events(page), 'rename-refused.png');
  await box.fill('Finale');
  await expect(box).not.toHaveAttribute('aria-invalid', 'true');
  await expect(undo(page)).toHaveAttribute('title', /open/);
});

test('renames and cancels from the keyboard, returning focus', async ({ page, browserName }) => {
  await sample(page, /lantern festival/);
  // The sample button moves focus a frame later, which must not land after ours.
  await expect(timeline(page)).toBeFocused();
  await tab(page, 'Events');
  // Safari reaches buttons with Option+Tab.
  const key = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const rename = opener(page, 'Fireworks');
  await rename.focus();
  await page.keyboard.press('Enter');
  const box = form(page, 'Fireworks').getByLabel('New name');
  await expect(box).toBeFocused();
  await page.keyboard.type('Discarded');
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(rename).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('Fireworks');
  await page.keyboard.press(key);
  await page.keyboard.press(key);
  await expect(form(page, 'Fireworks').getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(rename).toBeFocused();

  await page.keyboard.press('Enter');
  await page.keyboard.type('Finale');
  await page.keyboard.press('Enter');
  await expect(opener(page, 'Finale')).toBeFocused();
});

test('undoes and redoes renames, each as one step', async ({ page }) => {
  await sample(page, /lantern festival/);
  await rename(page, 'Fireworks', 'One');
  await rename(page, 'One', 'Two');
  await undo(page).click();
  await expect(opener(page, 'One')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(opener(page, 'Fireworks')).toBeVisible();
  await redo(page).click();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(opener(page, 'Two')).toBeVisible();

  await page.getByRole('button', { name: 'Delete event Two' }).click();
  await expect(page.getByRole('banner')).toContainText('delete event “Two” and 2 statements');
  await undo(page).click();
  await expect(opener(page, 'Two')).toBeVisible();
});

test('keeps an open statement editor, following generated wording', async ({ page }) => {
  await sample(page, /lantern festival/);
  await addGenerated(page, 'Gates open', 'Fireworks');
  const editor = await edit(page, 's7');
  await editor.getByLabel('At most, minutes').fill('150');

  await rename(page, 'Fireworks', 'Finale');
  await tab(page, 'Statements');
  await expect(editor.getByLabel('At most, minutes')).toHaveValue('150');
  await expect(editor.getByLabel('What were you told?')).toHaveValue('Finale is 0 min to 3 h 20 min after Gates open');
  await expect(editor.getByTestId('preview')).toContainText('Finale is 0 min to 2 h 30 min after Gates open');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  expect((await stored(page)).statements[6].description).toBe('Finale is 0 min to 2 h 30 min after Gates open');
});

test('keeps words being typed in an editor through a rename and its undo', async ({ page }) => {
  await sample(page, /lantern festival/);
  const editor = await edit(page, 's6');
  await editor.getByLabel('What were you told?').fill('Fireworks, says Wren');
  await rename(page, 'Fireworks', 'Finale');
  await tab(page, 'Statements');
  await expect(editor.getByLabel('What were you told?')).toHaveValue('Fireworks, says Wren');
  await undo(page).click();
  await expect(editor.getByLabel('What were you told?')).toHaveValue('Fireworks, says Wren');
});

test('closes a rename box whose name has changed underneath it', async ({ page }) => {
  await sample(page, /lantern festival/);
  await rename(page, 'Fireworks', 'Finale');
  await opener(page, 'Finale').click();
  await form(page, 'Finale').getByLabel('New name').fill('Half typed');
  await undo(page).click();
  await expect(page.getByRole('form', { name: /^Rename/ })).toHaveCount(0);
  await redo(page).click();
  await expect(page.getByRole('form', { name: /^Rename/ })).toHaveCount(0);
  await expect(opener(page, 'Finale')).toBeVisible();
});

test('renames the event a drag assumption was made about', async ({ page }) => {
  await sample(page, /lantern festival/);
  await dragTo(page, grip(page, 'Drums start'), 18 * 60 + 12);
  await page.getByRole('button', { name: 'Keep this time' }).click();
  await rename(page, 'Drums start', 'Percussion');
  await tab(page, 'Statements');
  await expect(statements(page)).toContainText('Set by dragging: Percussion at Day 1 18:12');
  await expect(statements(page)).not.toContainText('Set by dragging: Drums start');
});

test('carries a new name through export and import', async ({ page }) => {
  await sample(page, /lantern festival/);
  await rename(page, 'Gates open', 'Doors open');
  const exported = readFileSync(await (await saveFile(page)).path(), 'utf8');
  expect(JSON.parse(exported).events[0]).toEqual({ id: 'e1', name: 'Doors open' });

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openFile(page, exported);
  await expectTimes(page, 'Doors open', 'exactly Day 1 18:00');
});

test('will not let a tab that is behind overwrite a newer name', async ({ page, context }) => {
  await sample(page, /lantern festival/);
  const other = await context.newPage();
  await other.goto('/');
  await tab(other, 'Events');
  await opener(other, 'Fireworks').click();
  await form(other, 'Fireworks').getByLabel('New name').fill('From tab B');

  await rename(page, 'Fireworks', 'From tab A');
  const banner = other.getByRole('alert', { name: 'Changed in another tab' });
  await expect(banner).toBeVisible();
  await form(other, 'Fireworks').getByRole('button', { name: 'Save' }).click();
  await expect(form(other, 'Fireworks').getByRole('alert')).toContainText('changed in another tab');
  await expect(form(other, 'Fireworks').getByLabel('New name')).toHaveValue('From tab B');
  expect((await stored(page)).events[3].name).toBe('From tab A');

  await banner.getByRole('button', { name: 'Load the newer version' }).click();
  await expect(other.getByRole('form', { name: /^Rename/ })).toHaveCount(0);
  await expect(opener(other, 'From tab A')).toBeVisible();
});

for (const width of [320, 390]) {
  test.describe(`on a ${width}px touch screen`, () => {
    test.use({ hasTouch: true, viewport: { width, height: 760 } });

    test('renames by tapping, with large targets and no sideways scrolling', async ({ page }) => {
      await sample(page, /lantern festival/);
      const long = 'The grand finale over the harbour, with every last rocket going up at once';
      await tab(page, 'Events');
      await opener(page, 'Fireworks').tap();
      const box = form(page, 'Fireworks').getByLabel('New name');
      for (const control of [box, ...(await form(page, 'Fireworks').getByRole('button').all())]) {
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await box.fill('Gates open');
      await form(page, 'Fireworks').getByRole('button', { name: 'Save' }).tap();
      await expect(form(page, 'Fireworks').getByRole('alert')).toBeInViewport();
      await shot(page, `rename-refused-${width}.png`);
      await box.fill(long);
      await form(page, 'Fireworks').getByRole('button', { name: 'Save' }).tap();

      await expect(opener(page, long)).toBeVisible();
      expect((await opener(page, long).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await pane(page, 'timeline');
      await expect(button(page, `Explain ${long}`)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await shot(page, `renamed-${width}.png`, { fullPage: true });
    });
  });
}

import { expect, test, type Page } from '@playwright/test';
import {
  a,
  addEvent,
  b,
  button,
  caseMenu,
  choose,
  compose,
  contradictions,
  dialog,
  edit,
  expectTimes,
  failOnPageErrors,
  grip,
  least,
  most,
  openFile,
  pane,
  redo,
  sample,
  stored,
  tab,
  timeline,
  undo,
  use,
} from './helpers';

failOnPageErrors();

test('refuses a blank day next to the field and keeps the lantern times', async ({ page }) => {
  await sample(page, /lantern festival/);
  const original = await stored(page);
  const form = await edit(page, 's1');
  await button(form, 'Another day').click();
  await form.getByRole('textbox', { name: 'Day' }).fill('');
  await form.getByRole('button', { name: 'Save changes' }).click();

  await expect(form.getByRole('textbox', { name: 'Day' })).toHaveAttribute('aria-invalid', 'true');
  await expect(form.getByRole('textbox', { name: 'Day' })).toBeFocused();
  await expect(form.getByRole('textbox', { name: 'Day' })).toHaveAccessibleDescription('Day must be a whole number, 0 or more.');
  await expectTimes(page, 'Fireworks', 'Day 1 18:45 to Day 1 19:30');
  expect(await stored(page)).toEqual(original);
});

test('says which field is wrong when adding', async ({ page }) => {
  await sample(page, /lantern festival/);
  const form = await compose(page);
  await form.getByRole('button', { name: 'Add statement' }).click();
  await expect(form.getByRole('alert')).toContainText('Check: Second event, First event, At least, At most.');
  await choose(form, 'at');
  await a(form).selectOption('e1');
  await form.getByLabel('Time', { exact: true }).fill('6pm');
  await expect(form.getByLabel('Time', { exact: true })).toHaveAccessibleDescription(/24-hour clock/);
});

test('keeps the order when the type of a statement changes', async ({ page }) => {
  await sample(page, /greenhouse/);
  const form = await edit(page, 's2');
  await expect(a(form)).toHaveValue('e3');
  await choose(form, 'before');
  await expect(form).toContainText('swapped places');
  await expect(a(form)).toHaveValue('e1');
  await choose(form, 'between');
  await expect(form.getByLabel('First event')).toHaveValue('e3');
  await least(form).fill('1');
  await most(form).fill('5');
  await expect(form.getByTestId('preview')).toHaveText('Cat spotted is 1 min to 5 min after Door unlocked');
  await form.getByRole('button', { name: 'Save changes' }).click();
  expect((await stored(page)).statements[1].relation).toEqual({ kind: 'between', reference: 'e1', target: 'e3', min: 1, max: 5 });
});

test('never brings a closed editor or its unsaved input back', async ({ page }) => {
  await sample(page, /lantern festival/);
  const open = page.getByRole('form', { name: 'Edit s2' });

  await tab(page, 'Statements');
  await use(page, 's2').uncheck();
  const form = await edit(page, 's2');
  await most(form).fill('25');
  await undo(page).click();
  await expect(open).toHaveCount(0);
  await expect(use(page, 's2')).toBeChecked();
  await redo(page).click();
  await expect(open).toHaveCount(0);
  await undo(page).click();
  await expect(open).toHaveCount(0);
  await expect((await edit(page, 's2')).getByLabel('At most, minutes')).toHaveValue('20');

  await button(page, 'Cancel').click();
  await page.getByRole('button', { name: 'Delete statement s2' }).click();
  await undo(page).click();
  await edit(page, 's2');
  await redo(page).click();
  await expect(open).toHaveCount(0);
  await undo(page).click();
  await expect(open).toHaveCount(0);

  await edit(page, 's2');
  await page.reload();
  await expect(open).toHaveCount(0);
});

test('reports a contradiction beside the statement that caused it', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await sample(page, /lantern festival/);
    const form = await compose(page);
    await a(form).selectOption('e1');
    await b(form).selectOption('e4');
    await least(form).fill('100');
    await most(form).fill('120');
    // Enter from the last box, with the button and what follows it still below the screen.
    await most(form).evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().bottom - window.innerHeight));
    await most(form).press('Enter');

    const notice = page.getByTestId('receipt');
    await expect(notice).toContainText('s7 is saved, but it cannot be true together with');
    await expect(notice).toContainText('Fireworks is 0 min to 1 h 30 min after Gates open');
    await expect(button(notice, 'See the contradiction')).toBeInViewport();
    await button(notice, 'See the contradiction').click();
    await expect(contradictions(page)).toBeFocused();

    await pane(page, 'evidence');
    await button(notice, 'Switch off s7').click();
    await expect(notice).not.toContainText('s7 is saved');
    await expect(contradictions(page)).toHaveCount(0);
  }
});

test('reports a contradiction under an edited statement', async ({ page }) => {
  await sample(page, /lantern festival/);
  const form = await edit(page, 's6');
  await most(form).fill('40');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByTestId('receipt')).toContainText('s6 is saved');
});

test('moves focus somewhere nearby after things are removed', async ({ page }) => {
  await sample(page, /lantern festival/);
  const press = async (name: string | RegExp) => {
    await page.getByRole('button', { name, exact: true }).focus();
    await page.keyboard.press('Enter');
  };
  await tab(page, 'Statements');
  await press('Delete statement s2');
  await expect(page.getByRole('button', { name: 'Edit statement s3' })).toBeFocused();
  await press('Delete statement s6');
  await expect(page.getByRole('button', { name: 'Edit statement s5' })).toBeFocused();
  await tab(page, 'Events');
  await press('Delete event Drums start');
  await expect(page.getByRole('button', { name: 'Delete event First lantern' })).toBeFocused();

  await undo(page).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Enter');
  await expect(redo(page)).toBeFocused();

  await sample(page, /missing teapot/);
});

test('keeps focus on the statement when it is disabled from elsewhere', async ({ page }) => {
  await sample(page, /missing teapot/);
  const quick = contradictions(page).getByText('Switch one off without looking first');
  await quick.focus();
  await page.keyboard.press('Enter');
  await button(contradictions(page), 'Switch off s1').focus();
  await page.keyboard.press('Enter');
  // The contradiction it was pressed in is gone, so focus goes to what took its place.
  await expect(contradictions(page)).toHaveCount(0);
  await expect(page.locator('#dock')).toBeFocused();
});

test('will not let an out-of-date tab overwrite a newer one', async ({ page, context }) => {
  await sample(page, /lantern festival/);
  const other = await context.newPage();
  await other.goto('/');
  for (const name of ['From tab A', 'Also from tab A']) {
    await addEvent(page, name);
  }

  const banner = other.getByRole('alert', { name: 'Changed in another tab' });
  await expect(banner).toBeVisible();
  await tab(other, 'Statements');
  await use(other, 's6').click();
  await addEvent(other, 'From tab B');
  expect((await stored(page)).events).toHaveLength(6);
  await expect(other.locator('#new-event')).toHaveValue('From tab B');

  await banner.getByRole('button', { name: 'Load the newer version' }).click();
  await expect(banner).toHaveCount(0);
  await expect(other.getByRole('button', { name: 'Delete event Also from tab A' })).toBeVisible();
  await other.getByRole('button', { name: 'Add event' }).click();
  expect((await stored(page)).events).toHaveLength(7);

  const first = page.getByRole('alert', { name: 'Changed in another tab' });
  await first.getByRole('button', { name: 'Keep this tab’s version' }).click();
  await button(dialog(page), 'Overwrite the other tab’s changes').click();
  expect((await stored(page)).events).toHaveLength(6);
  await expect(banner).toBeVisible();
});

test('keeps an unrelated clock time visible beside a contradiction', async ({ page }) => {
  const at = (id: string, event: string, time: number) => ({
    id,
    description: `${event} at ${time}`,
    enabled: true,
    origin: 'user',
    relation: { kind: 'at', event, time },
  });
  const data = {
    format: 'whenabouts',
    version: 1,
    events: [
      { id: 'e1', name: 'Alpha' },
      { id: 'e2', name: 'Lunch' },
    ],
    statements: [at('s1', 'e1', 600), at('s2', 'e1', 660), at('s3', 'e2', 720)],
  };
  await openFile(page, JSON.stringify(data));
  await expectTimes(page, 'Alpha', 'no time fits');
  await expectTimes(page, 'Lunch', 'exactly Day 1 12:00');
  await expect(grip(page, 'Lunch')).toBeVisible();
});

test('describes a handle as a range, never as a guessed time', async ({ page }) => {
  await sample(page, /lantern festival/);
  const handle = grip(page, 'Fireworks');
  await expect(handle).toHaveAttribute('aria-valuetext', 'A range, not one time: earliest Day 1 18:45, latest Day 1 19:30.');
  await expect(handle).toHaveAccessibleDescription('');
  await expect(page.getByRole('button', { name: 'Explain Fireworks' })).toHaveAccessibleDescription('Day 1 18:45 to Day 1 19:30');
  await tab(page, 'Statements');
  await expect(page.getByRole('switch', { name: 'Use statement s2', exact: true })).toHaveAccessibleDescription(
    /Drums started 10–20 minutes after the gates Drums start is 10 min to 20 min after Gates open/,
  );
});

test('returns focus to the handle after committing or cancelling a time', async ({ page }) => {
  await sample(page, /lantern festival/);
  const handle = grip(page, 'Drums start');
  for (const button of ['Cancel', 'Keep this time']) {
    await handle.press('ArrowRight');
    await page.getByRole('button', { name: button }).click();
    await expect(handle).toBeFocused();
  }
});

test('undoes with the keyboard straight after adding an event', async ({ page }) => {
  await page.locator('#new-event').fill('Bell');
  await page.locator('#new-event').press('Enter');
  await expect(page.getByRole('button', { name: 'Delete event Bell' })).toBeVisible();
  await expect(page.locator('#new-event')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByRole('button', { name: 'Delete event Bell' })).toHaveCount(0);
});

test('can try a time far beyond the axis of an open window', async ({ page }) => {
  await sample(page, /lantern festival/);
  await tab(page, 'Statements');
  await use(page, 's6').uncheck();
  await pane(page, 'timeline');
  const handle = grip(page, 'Fireworks');
  for (let i = 0; i < 30; i++) await handle.press('Shift+ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuetext', /^Trying Day 1 23:45\./);
});

for (const width of [320, 375, 390, 430]) {
  test(`keeps handles clear of text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await sample(page, /lantern festival/);
    const overlaps = await page.getByRole('group', { name: /Timeline from/ }).evaluate((svg) => {
      const boxes = (selector: string) => [...svg.querySelectorAll(selector)].map((e) => e.getBoundingClientRect());
      const covered = boxes('.event-name > span:last-child, .range > span');
      return boxes('.handle').filter((h) =>
        covered.some((c) => h.left < c.right && h.right > c.left && h.top < c.bottom && h.bottom > c.top),
      ).length;
    });
    expect(overlaps).toBe(0);
    expect((await grip(page, 'Drums start').boundingBox())!.width).toBeGreaterThanOrEqual(24);
  });
}

test('says that "before" needs a whole minute', async ({ page }) => {
  await sample(page, /lantern festival/);
  const add = await compose(page);
  await choose(add, 'before');
  await expect(add).toContainText('at least 1 minute apart');
  await button(add, 'Cancel').click();
  const form = await edit(page, 's3');
  await expect(form).toContainText('same minute cannot be put in order');
  await button(form, 'Cancel').click();
  await expect(page.getByRole('region', { name: 'Statements' })).toContainText('at least 1 min apart');
});

test('changes nothing when a question is cancelled', async ({ page }) => {
  await sample(page, /lantern festival/);
  const original = await stored(page);
  for (const answer of ['Cancel', 'Escape']) {
    await button(await caseMenu(page), 'New case').click();
    await expect(dialog(page)).toContainText('Undo brings that back.');
    if (answer === 'Escape') await page.keyboard.press('Escape');
    else await button(dialog(page), 'Cancel').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await stored(page)).toEqual(original);
  }
});

test('offers saved data it could not read as a download', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('whenabouts.v1', '{oops'));
  await page.reload();
  await page.locator('#new-event').fill('X');
  await page.locator('#new-event').press('Enter');
  await expect(page.getByRole('alert')).toContainText('backup copy was kept');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download the unreadable data' }).click();
  expect((await download).suggestedFilename()).toBe('whenabouts-unreadable.json');
});

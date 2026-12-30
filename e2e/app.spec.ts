import { expect, test } from '@playwright/test';
import {
  a,
  addEvent,
  b,
  choose,
  clock,
  compose,
  contradictions,
  dragTo,
  expectTimes,
  failOnPageErrors,
  grip,
  openFile,
  sample,
  shot,
  stored,
  switchOff,
  tab,
  timeline,
  use,
  pane,
  most,
} from './helpers';

failOnPageErrors();

test('shows calculated windows for an anchored sample', async ({ page }) => {
  await sample(page, /lantern festival/);
  await expectTimes(page, 'Drums start', 'Day 1 18:10 to Day 1 18:20');
  await expectTimes(page, 'Fireworks', 'Day 1 18:45 to Day 1 19:30');
});

test('never shows clock times for an unanchored timeline', async ({ page }) => {
  await sample(page, /greenhouse/);
  await expectTimes(page, 'Sprinklers on', 'no known clock time');
  await expectTimes(page, 'Sprinklers on', 'exactly +15 min');
  await expectTimes(page, 'Tea poured', 'not connected');
  await expect(timeline(page)).not.toContainText('Day 1');
  await expect(timeline(page)).toContainText('No clock time is known here, so these are gaps between events, not times of day.');
  await expect(page.getByRole('figure', { name: /^Not tied to the clock/ })).toHaveCount(2);
});

test('explains a contradiction and recalculates when a statement is disabled', async ({ page }) => {
  await sample(page, /missing teapot/);
  const conflict = contradictions(page);
  await expect(conflict).toContainText('They miss by 15 minutes');
  await conflict.getByText('Show the sums').click();
  await expect(conflict).toContainText('0 ≤ −15 min');
  await expect(conflict).toContainText('the alarm was raised 5–10 minutes after it vanished');
  await shot(page, '07-contradiction.png', { fullPage: true });

  await switchOff(page, 's1');
  await expect(conflict).toHaveCount(0);
  await expectTimes(page, 'Alarm raised', '0 min to +20 min');

  await tab(page, 'Statements');
  await use(page, 's1').check();
  await pane(page, 'timeline');
  await expect(conflict).toBeVisible();
});

test('builds a timeline through the forms and persists it', async ({ page }) => {
  for (const name of ['Bell', '<img src=x onerror=alert(1)>']) {
    await addEvent(page, name);
  }
  let form = await compose(page);
  await choose(form, 'at');
  await a(form).selectOption('e1');
  await form.getByLabel('Time', { exact: true }).fill('09:30');
  await form.getByRole('button', { name: 'Add statement' }).click();

  form = await compose(page);
  await choose(form, 'between');
  await a(form).selectOption('e1');
  await b(form).selectOption('e2');
  await form.getByLabel('At least, minutes').fill('20');
  await form.getByLabel('At most, minutes').fill('10');
  await form.getByRole('button', { name: 'Add statement' }).click();
  await expect(form.getByRole('alert')).toContainText('Check: At most');
  await expect(most(form)).toHaveAccessibleDescription(/minimum cannot be larger/);

  await form.getByLabel('At least, minutes').fill('10');
  await form.getByLabel('At most, minutes').fill('20');
  await form.getByRole('button', { name: 'Add statement' }).click();
  await expectTimes(page, '<img', 'Day 1 09:40 to Day 1 09:50');
  await expect(page.locator('img')).toHaveCount(0);

  await page.reload();
  await expectTimes(page, '<img', 'Day 1 09:40 to Day 1 09:50');
});

test('drags inside the window, previews, then cancels or commits', async ({ page }) => {
  await sample(page, /lantern festival/);
  const original = await stored(page);
  const handle = grip(page, 'Drums start');

  await dragTo(page, handle, clock(18, 20));
  await expect(page.getByTestId('window-e3')).toHaveText('Day 1 18:25 to Day 1 18:35');
  expect(await stored(page)).toEqual(original);
  await shot(timeline(page), '05-timeline-dragging.png');

  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('window-e3')).toHaveText('Day 1 18:15 to Day 1 18:35');
  expect(await stored(page)).toEqual(original);

  await dragTo(page, handle, clock(18, 20));
  await page.getByRole('button', { name: 'Keep this time' }).click();
  const after = await stored(page);
  expect(after.statements.slice(0, original.statements.length)).toEqual(original.statements);
  expect(after.statements.at(-1)).toMatchObject({ origin: 'drag', relation: { kind: 'at', event: 'e2', time: clock(18, 20) } });

  await dragTo(page, handle, clock(18, 12));
  await expect(page.getByRole('status')).toContainText('replaces your earlier drag assumption s7');
  await page.getByRole('button', { name: 'Keep this time' }).click();
  expect((await stored(page)).statements).toHaveLength(original.statements.length + 1);
});

test('marks an invalid position and refuses to commit it', async ({ page }) => {
  await sample(page, /lantern festival/);
  const original = await stored(page);
  const handle = grip(page, 'Drums start');

  await dragTo(page, handle, clock(18, 35));
  await expect(handle).toHaveClass(/invalid/);
  await expect(page.getByRole('status')).toContainText('Not possible. Allowed: Day 1 18:10 to Day 1 18:20.');
  await expect(page.getByRole('status')).toContainText('Drums started 10–20 minutes after the gates');
  await expect(page.getByRole('button', { name: 'Keep this time' })).toBeDisabled();
  await shot(timeline(page), '06-timeline-invalid.png');

  await page.keyboard.press('Escape');
  await handle.focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(await stored(page)).toEqual(original);
});

test('supports dragging from the keyboard', async ({ page }) => {
  await sample(page, /lantern festival/);
  const handle = grip(page, 'Drums start');
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuetext', /^Trying Day 1 18:17\. A range, not one time/);
  await page.keyboard.press('Enter');
  expect((await stored(page)).statements.at(-1).relation.time).toBe(clock(18, 17));
});

test('drags offsets in an unanchored group', async ({ page }) => {
  await sample(page, /greenhouse/);
  const handle = grip(page, 'Cat spotted');
  await dragTo(page, handle, 4);
  await expect(page.getByRole('status')).toContainText('Cat spotted +4 min from Door unlocked');
  await page.getByRole('button', { name: 'Keep this time' }).click();
  expect((await stored(page)).statements.at(-1).relation).toMatchObject({ kind: 'difference', min: 4, max: 4 });
});

test('survives loading other data while a drag is pending', async ({ page }) => {
  const small = {
    format: 'whenabouts',
    version: 1,
    events: [
      { id: 'e1', name: 'First' },
      { id: 'e2', name: 'Second' },
    ],
    statements: [
      { id: 's1', description: 'link', enabled: true, origin: 'user', relation: { kind: 'before', first: 'e1', second: 'e2' } },
    ],
  };
  await openFile(page, JSON.stringify(small));
  await grip(page, 'Second').press('ArrowRight');
  await expect(page.getByRole('status')).toBeVisible();

  await sample(page, /lantern festival/);
  await expect(grip(page, 'Fireworks')).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('screenshot of the whole interface', async ({ page }) => {
  await sample(page, /lantern festival/);
  await expectTimes(page, 'Fireworks', '18:45');
  await shot(page, '05-timeline.png', { fullPage: true });
});

import { expect, test, type Page } from '@playwright/test';
import type { RelationKind } from '../src/engine';
import {
  a,
  b,
  button,
  choose,
  compose,
  contradictions,
  edit,
  explain,
  failOnPageErrors,
  fits,
  inspect,
  least,
  most,
  openFile,
  pane,
  sample,
  stored,
  tab,
  tabTo,
  timeline,
  undo,
  why,
} from './helpers';

failOnPageErrors();

/** How much of the graph is on screen, from nothing to all of it. */
const showing = (page: Page) =>
  page.locator('.timeline').evaluate((e) => {
    const box = e.getBoundingClientRect();
    const seen = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
    return Math.max(0, seen) / box.height;
  });

for (const [width, height] of [[1440, 900], [1200, 1000], [1100, 700]] as const) {
  test(`keeps the timeline on screen while a statement is written, at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await sample(page, /model railway/);
    await compose(page);
    expect(await showing(page)).toBe(1);
    await button(page, 'Cancel').click();
    await edit(page, 's12');
    expect(await showing(page)).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  });
}

test('keeps a half-written statement through other lists, the timeline and a narrower window', async ({ page }) => {
  await sample(page, /lantern festival/);
  const form = await compose(page);
  await page.locator('#told').fill('Someone saw the van');
  await choose(form, 'between');
  await least(form).fill('7');
  await tab(page, 'Events');
  await tab(page, 'Clocks');
  await page.setViewportSize({ width: 390, height: 844 });
  await pane(page, 'timeline');
  await button(page, 'Explain Fireworks').click();
  await page.setViewportSize({ width: 1200, height: 1000 });
  await tab(page, 'Statements');
  await expect(page.locator('#told')).toHaveValue('Someone saw the van');
  await expect(least(form)).toHaveValue('7');
  await page.locator('#told').press('Escape');
  await expect(page.locator('#told')).toHaveValue('Someone saw the van');
});

test('opens a case, and each half of a small screen, at its top', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const top = () => expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  const down = async () => {
    await page.evaluate(() => scrollTo(0, 400));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
  };
  await down();
  await sample(page, /model railway/);
  await expect(timeline(page)).toBeFocused();
  await top();
  await down();
  await pane(page, 'evidence');
  await top();
  await down();
  await pane(page, 'timeline');
  await top();
});

test('does not blame opening a sample for what it contains', async ({ page }) => {
  await sample(page, /missing teapot/);
  await expect(contradictions(page)).toContainText('They miss by 15 minutes');
  await expect(contradictions(page)).not.toContainText('Your last change');
  await expect(page.getByRole('banner')).not.toContainText('This created');
});

test('leaves focus alone when a late frame finds the person has moved on', async ({ page }) => {
  await sample(page, /lantern festival/);
  await tab(page, 'Statements');
  await page.evaluate(() => {
    const soon = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (run) => soon(() => setTimeout(() => run(performance.now()), 600));
  });
  const form = await compose(page);
  await b(form).selectOption({ label: 'New event…' });
  await expect(page.getByLabel('Name of the new event')).toBeFocused();
  await page.waitForTimeout(1000);
  await expect(page.getByLabel('Name of the new event')).toBeFocused();
});

test('names a new event without leaving the sentence', async ({ page }) => {
  await sample(page, /lantern festival/);
  const form = await compose(page);
  await a(form).selectOption({ label: 'Fireworks' });
  await b(form).selectOption({ label: 'New event…' });
  const box = page.getByLabel('Name of the new event');
  await expect(box).toBeFocused();
  await box.fill('fireworks');
  await box.press('Enter');
  await expect(form.getByRole('alert')).toContainText('There is already an event');
  await box.fill('Crowd leaves');
  await box.press('Enter');
  await expect(b(form)).toBeFocused();
  await expect(b(form).locator('option:checked')).toHaveText('Crowd leaves');
  await least(form).fill('5');
  await most(form).fill('9');
  await button(form, 'Add statement').click();
  const after = await stored(page);
  expect(after.events.at(-1)).toEqual({ id: 'e5', name: 'Crowd leaves' });
  expect(after.statements.at(-1).relation).toEqual({ kind: 'between', reference: 'e4', target: 'e5', min: 5, max: 9 });
});

test('says what a change did to the possible times', async ({ page }) => {
  await sample(page, /lantern festival/);
  await expect(page.getByTestId('receipt')).toHaveCount(0);
  const form = await edit(page, 's2');
  await most(form).fill('15');
  await button(form, 'Save changes').click();
  await expect(page.getByTestId('receipt')).toContainText('Drums start now ends at Day 1 18:15, was Day 1 18:20.');
  await undo(page).click();
  await expect(page.getByTestId('receipt')).toContainText('Drums start now ends at Day 1 18:20, was Day 1 18:15.');
});

test('shows a statement left out beside the case as it is, on the timeline', async ({ page }) => {
  await sample(page, /missing teapot/);
  const before = await stored(page);
  await button(page, 'What if s1?').click();
  await expect(timeline(page)).toBeVisible();
  await expect(page.locator('.supposing')).toContainText('Supposing s1 is wrong Nothing in your case has changed.');
  await expect(page.locator('.bar.supposed').first()).toBeVisible();
  await page.locator('#what-if-result').press('Escape');
  await expect(page.locator('.supposing')).toHaveCount(0);
  await expect(page.locator('.bar.supposed')).toHaveCount(0);
  await expect(contradictions(page)).toBeFocused();
  expect(await stored(page)).toEqual(before);
});

test('opens help with ? and closes it with Escape, unless something is being typed', async ({ page }) => {
  await sample(page, /lantern festival/);
  await expect(timeline(page)).toBeFocused();
  await page.keyboard.press('?');
  await expect(page.locator('#help-page')).toBeFocused();
  await expect(page.locator('#help-page')).toContainText('Keyboard shortcuts');
  await page.keyboard.press('Escape');
  await expect(page.locator('#help-page')).toHaveCount(0);
  await tab(page, 'Events');
  await page.locator('#new-event').press('?');
  await expect(page.locator('#new-event')).toHaveValue('?');
  await expect(page.locator('#help-page')).toHaveCount(0);
});

test('keeps the colours chosen in Help', async ({ page }) => {
  await page.locator('#help').click();
  await page.getByRole('radio', { name: 'Dark' }).check();
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await ground();
  await page.reload();
  expect(await ground()).toBe(dark);
  await page.locator('#help').click();
  await page.getByRole('radio', { name: 'Light' }).check();
  expect(await ground()).not.toBe(dark);
});

test('skips past the lists and back', async ({ page }) => {
  await sample(page, /model railway/);
  const skip = button(page, 'none').or(page.getByRole('link', { name: 'Skip to timeline' }));
  await skip.focus();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(timeline(page)).toBeFocused();
  await page.getByRole('link', { name: 'Skip to what you’ve been told' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: /^Statements/ })).toBeFocused();
});

const KINDS: RelationKind[] = ['before', 'after', 'exactly', 'between', 'difference', 'at', 'within', 'reading', 'offset', 'calibration'];
const LONG = 'W'.repeat(80);

for (const width of [320, 375, 430, 768, 1100]) {
  test(`fits ${width}px with long names, in every kind of statement and every pane`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const said = (id: string, relation: object) => ({ id, description: `${id} ${LONG}`, relation, enabled: true, origin: 'user' });
    await openFile(page, JSON.stringify({
      format: 'whenabouts',
      version: 3,
      events: [{ id: 'e1', name: LONG }, { id: 'e2', name: `${LONG.slice(1)}V` }],
      clocks: [{ id: 'c1', name: LONG }, { id: 'c2', name: `${LONG.slice(1)}V`, drift: { seconds: 30, per: 'day' } }],
      statements: [
        said('s1', { kind: 'offset', clock: 'c1', min: 3, max: 6 }),
        said('s2', { kind: 'reading', clock: 'c1', event: 'e1', shown: 700, early: 0, late: 1 }),
        said('s3', { kind: 'between', reference: 'e1', target: 'e2', min: 5, max: 9 }),
        said('s4', { kind: 'reading', clock: 'c2', event: 'e2', shown: 710, early: 0, late: 1 }),
        said('s5', { kind: 'at', event: 'e2', time: 900 }),
      ],
    }));
    await fits(page);
    const form = await compose(page);
    for (const kind of KINDS) {
      await choose(form, kind);
      await fits(page);
    }
    await button(form, 'Cancel').click();
    await fits(page);
    await tab(page, 'Events');
    await fits(page);
    for (const clock of [LONG, `${LONG.slice(1)}V`]) {
      await inspect(page, clock);
      await fits(page);
    }
    await pane(page, 'timeline');
    await button(page, '1 contradiction').click();
    await fits(page);
    await button(page, 'What if s5?').click();
    await expect(page.getByTestId('outcome')).toBeVisible();
    await fits(page);
    await button(timeline(page), 'Table').click();
    await fits(page);
  });
}

for (const width of [320, 768, 1200]) {
  test(`fits ${width}px with a long name on a clock that was reset`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const said = (id: string, relation: object) => ({ id, description: `${id} ${LONG}`, relation, enabled: true, origin: 'user' });
    await openFile(page, JSON.stringify({
      format: 'whenabouts',
      version: 4,
      events: [{ id: 'e1', name: 'Door' }, { id: 'e2', name: LONG }, { id: 'e3', name: 'Gate' }],
      clocks: [{ id: 'c1', name: `${LONG.slice(1)}V`, resets: [{ id: 'r1', event: 'e2' }] }],
      statements: [
        said('s1', { kind: 'calibration', clock: 'c1', shown: 608, early: 0, late: 1, min: 600, max: 600, epoch: 'r1' }),
        said('s2', { kind: 'reading', clock: 'c1', event: 'e3', shown: 708, early: 0, late: 1, epoch: 'r1' }),
        said('s3', { kind: 'at', event: 'e2', time: 550 }),
      ],
    }));
    await fits(page);
    // Its limits pass through a check on the clock, and both statements are named.
    await explain(page, 'Gate');
    await expect(why(page).locator('[data-side="earliest"]')).toContainText('s1');
    await expect(why(page).locator('[data-side="earliest"]')).toContainText('s2');
    await fits(page);
    await inspect(page, `${LONG.slice(1)}V`);
    await fits(page);
    await page.getByRole('button', { name: /^Remove the reset at/ }).click();
    await fits(page);
    await button(page, 'Keep it').click();
    await page.getByRole('button', { name: /^Change the reset at/ }).click();
    await expect(page.getByRole('region', { name: 'Reset', exact: true })).toBeVisible();
    await fits(page);
  });
}

for (const width of [390, 768, 1200, 1440]) {
  test(`shows whole times, clear of each other, over several days at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const said = (id: string, relation: object) => ({ id, description: id, relation, enabled: true, origin: 'user' });
    await openFile(page, JSON.stringify({
      format: 'whenabouts',
      version: 4,
      events: [{ id: 'e1', name: 'Door' }, { id: 'e2', name: 'Gate' }, { id: 'e3', name: 'Lights' }, { id: 'e4', name: 'Camera put right' }],
      clocks: [{ id: 'c1', name: 'Camera', resets: [{ id: 'r1', event: 'e4' }] }],
      statements: [
        said('s1', { kind: 'calibration', clock: 'c1', shown: 608, early: 0, late: 1, min: 600, max: 600 }),
        said('s2', { kind: 'reading', clock: 'c1', event: 'e1', shown: 720, early: 0, late: 1 }),
        said('s3', { kind: 'calibration', clock: 'c1', shown: 1500, early: 0, late: 1, min: 1500, max: 1500, epoch: 'r1' }),
        said('s4', { kind: 'reading', clock: 'c1', event: 'e2', shown: 1700, early: 0, late: 1, epoch: 'r1' }),
        said('s5', { kind: 'at', event: 'e4', time: 2000 }),
        said('s6', { kind: 'between', reference: 'e2', target: 'e3', min: 10, max: 25 }),
      ],
    }));
    await expect(page.getByTestId('window-e4')).toHaveText('Day 1 11:51 or later');
    const faults = await timeline(page).evaluate((root) => {
      const found: string[] = [];
      for (const e of root.querySelectorAll('.range > span, .lane text')) {
        const box = e.getBoundingClientRect();
        if (box.right > innerWidth || box.left < 0) found.push(`cut off: ${e.textContent}`);
      }
      for (const lane of root.querySelectorAll('.lane')) {
        const [a, b] = [...lane.querySelectorAll('text')].map((t) => t.getBoundingClientRect()).sort((p, q) => p.left - q.left);
        if (a && b && a.right + 4 > b.left) found.push(`run together: ${lane.textContent}`);
      }
      return found;
    });
    expect(faults).toEqual([]);
  });
}

for (const [width, height] of [[390, 844], [820, 1180], [1200, 1000]] as const) {
  test(`never leaves focus under the bars at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await sample(page, /model railway/);
    for (const which of ['evidence', 'timeline'] as const) {
      await pane(page, which);
      await page.locator(which === 'evidence' ? '#tab-statements' : '#timeline').focus();
      for (let i = 0; i < 45; i++) {
        await page.keyboard.press(test.info().project.name === 'webkit' ? 'Alt+Tab' : 'Tab');
        const hidden = await page.evaluate(() => {
          const e = document.activeElement!;
          if (e === document.body || e.closest('.top, .bottom, .skip')) return null;
          const box = e.getBoundingClientRect();
          const [x, y] = [box.left + box.width / 2, box.top + Math.min(box.height / 2, 12)];
          const top = document.elementFromPoint(x, y);
          return top && !top.closest('.top, .bottom, .coach') ? null : e.outerHTML.slice(0, 120);
        });
        expect(hidden).toBeNull();
      }
    }
  });
}

test('moves nothing when less motion is asked for', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await sample(page, /missing teapot/);
  await button(page, 'What if s1?').click();
  const longest = await page.evaluate(() =>
    Math.max(...[...document.querySelectorAll('*')].flatMap((e) => {
      const s = getComputedStyle(e);
      return `${s.transitionDuration}, ${s.animationDuration}`.split(', ').map(parseFloat);
    })),
  );
  expect(longest).toBeLessThanOrEqual(0.01);
  await tabTo(page, button(page, 'Stop supposing'));
});

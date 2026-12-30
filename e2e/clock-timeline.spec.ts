import { expect, test, type Locator, type Page } from '@playwright/test';
import { ORIGIN, readingRange } from '../scripts/verification/checker';
import { clockCase, random } from '../scripts/verification/generate';
import { button, clock, dragTo, explain, failOnPageErrors, grip, region, sample, shot, tab, timeline, undo, use, why } from './helpers';

failOnPageErrors();

const lane = (page: Page, id: string) => page.getByTestId(`reading-${id}`);

/** The minutes a bracket spans, measured from where it is drawn against its axis. */
const drawn = (bracket: Locator) =>
  bracket.evaluate((path: SVGPathElement) => {
    const svg = path.closest('.rows, .dispute')!;
    const ticks = [...svg.querySelectorAll('.axis g')].map((t) => ({
      x: Number(t.querySelector('.major')!.getAttribute('x1')),
      text: t.querySelector('text')!.textContent!,
    }));
    const minutes = (text: string) => {
      const [, h, m] = /(\d+):(\d+)$/.exec(text)!;
      return Number(h) * 60 + Number(m);
    };
    const [a, b] = [ticks[0]!, ticks.at(-1)!];
    const box = path.getBBox();
    const at = (x: number) => minutes(a.text) + ((x - a.x) / (b.x - a.x)) * (minutes(b.text) - minutes(a.text));
    return [at(box.x), at(box.x + box.width)];
  });

test('draws each reading where its own clock puts it, as a range', async ({ page }) => {
  await sample(page, /model railway/);
  const expected: [string, number, number][] = [
    ['s2', clock(14, 2), clock(14, 7)],
    ['s5', clock(14, 4), clock(14, 8)],
    ['s3', clock(14, 29), clock(14, 34)],
    ['s12', clock(15, 28), clock(15, 31)],
    ['s14', clock(15, 40), clock(15, 43)],
  ];
  for (const width of [1200, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [id, from, to] of expected) {
      await expect(async () => {
        const [a, b] = await drawn(lane(page, id).locator('.span'));
        expect(a).toBeCloseTo(from, 0);
        expect(b).toBeCloseTo(to, 0);
      }).toPass();
    }
  }
  await expect(lane(page, 's2')).toHaveAccessibleName(
    's2: Hall camera showed Day 1 14:14. By that clock alone: Day 1 14:02 to Day 1 14:07.',
  );
});

test('draws random cases exactly as the independent checker works them out', async ({ page }) => {
  const rng = random(2024);
  let compared = 0;
  for (let i = 0; i < 25; i++) {
    const { case: c } = clockCase(rng);
    const file = {
      format: 'whenabouts',
      version: 2,
      events: c.events.map((id) => ({ id, name: id })),
      clocks: c.clocks!.map((id) => ({ id, name: id })),
      statements: c.statements.map((s) => ({ ...s, description: s.id, origin: 'user' })),
    };
    await page.evaluate((text) => localStorage.setItem('whenabouts.v1', text), JSON.stringify(file));
    await page.reload();
    await expect(timeline(page)).toBeVisible();
    const seen = await page.evaluate(() =>
      [...document.querySelectorAll('.event-row svg[data-plot-left]')].flatMap((svg) => {
        const reference = svg.closest('figure')!.querySelector('select')?.value ?? null;
        const handle = svg.closest('figure')!.querySelector('[role=slider]');
        const [lo, hi] = [Number(handle?.getAttribute('aria-valuemin')), Number(handle?.getAttribute('aria-valuemax'))];
        const left = Number(svg.getAttribute('data-plot-left'));
        const plot = (svg as SVGSVGElement).width.baseVal.value - left - Number(svg.getAttribute('data-plot-right'));
        const minute = (x: number) => lo + ((x - left) / plot) * (hi - lo);
        return [...svg.querySelectorAll('.lane')].map((mark) => {
          const span = mark.querySelector<SVGPathElement>('.span, .instant');
          const box = span?.getBBox();
          return {
            id: mark.getAttribute('data-testid')!.replace('reading-', ''),
            reference,
            aside: mark.classList.contains('aside'),
            from: box ? minute(box.x) : null,
            to: box ? minute(box.x + box.width) : null,
            pixel: (hi - lo) / plot,
          };
        });
      }),
    );
    for (const mark of seen) {
      const reading = c.statements.find((s) => s.id === mark.id)!;
      const want = readingRange(c, reading, mark.reference ?? ORIGIN);
      expect(mark.aside, mark.id).toBe(want.setAside);
      expect(mark.from !== null, mark.id).toBe(want.basis !== null);
      // Open ends run to the edge of the axis; the arrow there is not a limit.
      if (want.min !== null) expect(Math.abs(mark.from! - want.min)).toBeLessThanOrEqual(mark.pixel);
      if (want.max !== null) expect(Math.abs(mark.to! - want.max)).toBeLessThanOrEqual(mark.pixel);
      compared++;
    }
  }
  expect(compared).toBeGreaterThan(40);
});

test('never draws a set-aside or disputed reading as a possible time', async ({ page }) => {
  await sample(page, /model railway/);
  const possible = page.getByRole('group', { name: /^Timeline from/ }).first();
  await expect(lane(page, 's9')).toContainText('not in use: its clock’s statements disagree');
  await expect(lane(page, 's9')).toHaveAccessibleName(/Not in use, because the statements about Toy stall till disagree/);
  await expect(lane(page, 's9').locator('.span, .instant')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Toy stall till is not in use' })).toContainText('Glove handed in: Day 1 14:50, not in use');

  const dispute = page.getByRole('figure', { name: 'Ticket machine and Tea room clock disagree about Raffle drawn' });
  await expect(dispute).toContainText('They cannot all be right');
  await expect(dispute.locator('.lane')).toHaveCount(2);
  await expect(dispute.getByRole('slider')).toHaveCount(0);
  await expect(possible.locator('[data-testid="reading-s12"], [data-testid="reading-s14"]')).toHaveCount(0);

  await tab(page, 'Statements');
  // Either repair moves the readings to where they belong, and undo takes them back.
  await use(page, 's14').uncheck();
  await expect(dispute).toHaveCount(0);
  await expect(possible.getByTestId('reading-s12')).toBeVisible();
  await expect(lane(page, 's14')).toHaveCount(0);
  await use(page, 's8').uncheck();
  await expect(lane(page, 's9').locator('.span')).toHaveCount(1);
  await expect(page.getByTestId('window-e4')).toHaveText('Day 1 14:39 to Day 1 14:41');
  await undo(page).click();
  await undo(page).click();
  await expect(dispute).toBeVisible();
  await expect(lane(page, 's9').locator('.span')).toHaveCount(0);
});

test('tells apart a stated error, one worked out from elsewhere and none at all', async ({ page }) => {
  await sample(page, /model railway/);
  await tab(page, 'Statements');
  for (const id of ['s1', 's4', 's13']) await use(page, id).uncheck();
  await expect(lane(page, 's12')).toHaveClass(/own/);
  await expect(lane(page, 's3')).toHaveClass(/linked/);
  await expect(lane(page, 's3')).toHaveAccessibleName(/worked out from the other statements: \+29 min to \+34 min/);
  await expect(lane(page, 's14')).toHaveClass(/unplaced/);
  await expect(lane(page, 's14')).toContainText('no time by itself');
  await button(timeline(page), 'How to read this').click();
  await expect(region(page, 'Help')).toContainText('The clock’s error was worked out from other statements, so this is not separate evidence.');

  // Measured from the derailment, which the camera saw, its other reading speaks for itself.
  await timeline(page).getByLabel('Measured from').first().selectOption({ label: 'Express derails' });
  await expect(lane(page, 's3')).toHaveClass(/own/);
  await expect(lane(page, 's3')).toHaveAccessibleName(/By that clock alone: \+26 min to \+28 min/);
  await expect(lane(page, 's2')).toContainText('the zero point here');
  await explain(page, 'Express derails');
  await expect(page.getByRole('group', { name: 'Clock readings' }).getByRole('listitem')).toHaveCount(3);
});

test('still drags and explains events that have readings under them', async ({ page }) => {
  await sample(page, /model railway/);
  await explain(page, 'Cat on the line');
  await expect(lane(page, 's5')).toHaveClass(/explains/);
  await expect(lane(page, 's3')).not.toHaveClass(/explains/);
  await dragTo(page, grip(page, 'Express derails'), clock(14, 5));
  await page.getByRole('button', { name: 'Keep this time' }).click();
  await expect(page.getByTestId('window-e2')).toHaveText('exactly Day 1 14:05');
  await expect(page.getByTestId('window-e3')).toHaveText('Day 1 14:31 to Day 1 14:33');
  // What the camera says by itself has not changed.
  await expect(lane(page, 's3')).toHaveAccessibleName(/Day 1 14:29 to Day 1 14:34/);
  await explain(page, 'Tunnel lights fail');
  await expect(why(page)).toContainText('by that clock alone: Day 1 14:29 to Day 1 14:34');
});

test('counts the readings it has no room to draw', async ({ page }) => {
  const readings = Array.from({ length: 8 }, (_, i) => ({
    id: `s${i + 2}`,
    description: 'seen',
    relation: { kind: 'reading', event: 'e1', clock: 'c1', shown: 600 + (i % 2), early: 0, late: 1 },
    enabled: true,
    origin: 'user',
  }));
  const offset = { id: 's1', description: 'right', relation: { kind: 'offset', clock: 'c1', min: 0, max: 0 }, enabled: true, origin: 'user' };
  const file = { format: 'whenabouts', version: 2, events: [{ id: 'e1', name: 'Bell' }], clocks: [{ id: 'c1', name: 'A clock with a name far too long for the margin beside it' }], statements: [offset, ...readings] };
  await page.evaluate((text) => localStorage.setItem('whenabouts.v1', text), JSON.stringify(file));
  await page.reload();
  await expect(page.locator('.lane')).toHaveCount(5);
  await expect(timeline(page)).toContainText('and 3 more, listed when you choose this event');
  await explain(page, 'Bell');
  await expect(page.getByRole('group', { name: 'Clock readings' }).getByRole('listitem')).toHaveCount(8);
});

test('says nothing about clocks in a case without them', async ({ page }) => {
  await sample(page, /lantern festival/);
  await expect(page.locator('.lane, .dispute, .set-aside')).toHaveCount(0);
  await expect(timeline(page)).not.toContainText(/bracket|showed/);
});

test('keeps its text and marks inside a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await sample(page, /model railway/);
  const outside = await page.evaluate(() =>
    [...document.querySelectorAll('.timeline svg text, .timeline svg path, .timeline .range, .timeline .event-name span:last-child')]
      .filter((e) => {
        const box = e.getBoundingClientRect();
        return box.width > 0 && (box.left < 0 || box.right > innerWidth);
      })
      .map((e) => e.textContent),
  );
  expect(outside).toEqual([]);
  await shot(timeline(page), 'clock-timeline-phone.png');
});

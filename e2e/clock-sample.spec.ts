import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  button,
  caseMenu,
  dialog,
  expectTimes,
  failOnPageErrors,
  newCase,
  openFile,
  region,
  sample,
  saveFile,
  stored,
  switchOff,
  tab,
  undo,
} from './helpers';

failOnPageErrors();

const resetOffered = async (page: Page) => {
  const offered = await button(await caseMenu(page), 'Reset this sample').count();
  await page.keyboard.press('Escape');
  return offered;
};

test('opens the clock sample with one clock set aside and everything else intact', async ({ page }) => {
  await sample(page, /model railway/);
  const problems = region(page, 'Contradictions');
  await expect(problems).toContainText('2 separate contradictions');
  await expect(problems.getByRole('group', { name: 'The statements about Toy stall till disagree' })).toBeVisible();

  await expectTimes(page, 'Express derails', 'Day 1 14:04 to Day 1 14:07');
  await expectTimes(page, 'Tunnel lights fail', 'Day 1 14:30 to Day 1 14:34');
  await expectTimes(page, 'Cat on the line', 'Day 1 13:58 to Day 1 14:04');
  await expectTimes(page, 'Glove handed in', 'no known clock time');
  await expectTimes(page, 'Raffle drawn', 'no time fits');
  await expect(page.getByTestId('window-e8')).toHaveText('+20 min to +25 min');

  await switchOff(page, 's8');
  await expectTimes(page, 'Glove handed in', 'Day 1 14:39 to Day 1 14:41');
  await switchOff(page, 's14');
  await expect(problems).toHaveCount(0);
});

test('resets an edited sample in one step that undo can take back', async ({ page }) => {
  await sample(page, /model railway/);
  const original = await stored(page);
  expect(await resetOffered(page)).toBe(0);

  await tab(page, 'Events');
  await button(page, 'Delete event Cat on the line').click();
  await tab(page, 'Clocks');
  await button(page, 'Delete clock Hall camera').click();
  const edited = await stored(page);
  await button(await caseMenu(page), 'Reset this sample').click();
  expect(await stored(page)).toEqual(edited);
  await button(dialog(page), 'Discard my changes').click();
  expect(await stored(page)).toEqual(original);
  await expect(undo(page)).toBeFocused();
  expect(await resetOffered(page)).toBe(0);
  await undo(page).focus();

  await page.keyboard.press('Enter');
  expect(await stored(page)).toEqual(edited);
});

test('keeps the sample through a reload, an export and an import', async ({ page }) => {
  await sample(page, /model railway/);
  const original = await stored(page);
  await page.reload();
  expect(await stored(page)).toEqual(original);
  await expectTimes(page, 'Express derails', 'Day 1 14:04 to Day 1 14:07');

  const text = readFileSync(await (await saveFile(page)).path(), 'utf8');
  await newCase(page);
  await openFile(page, text);
  expect(await stored(page)).toEqual(original);
  await expectTimes(page, 'Express derails', 'Day 1 14:04 to Day 1 14:07');
});

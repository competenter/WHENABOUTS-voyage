import { expect, test, type Locator, type Page } from '@playwright/test';
import type { RelationKind } from '../src/engine';
import { GROUPS, groupOf } from '../src/interaction/statementDraft';

/** Opens the app before each test and fails the test on any page or console error. */
export function failOnPageErrors() {
  const errors: string[] = [];
  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto('/');
  });
  test.afterEach(() => {
    expect(errors).toEqual([]);
  });
}

export const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('whenabouts.v1')!));
export const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
export const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true });
export const list = (scope: Locator, name: string) => scope.getByRole('combobox', { name, exact: true });
export const undo = (page: Page) => page.locator('#undo');
export const redo = (page: Page) => page.locator('#redo');
export const use = (page: Page, id: string) => page.locator(`#use-${id}`);
export const timeline = (page: Page) => region(page, 'Timeline');
export const contradictions = (page: Page) => region(page, 'Contradictions');
export const why = (page: Page) => region(page, 'Why these times');
export const about = (page: Page, clock: string) => page.getByRole('group', { name: `About ${clock}`, exact: true });
export const grip = (page: Page, event: string) => page.getByRole('slider', { name: `Time of ${event}`, exact: true });
export const dialog = (page: Page) => page.getByRole('dialog');

const starting = (page: Page) => region(page, 'Getting started');

/** Where only half of the app fits, shows the half that is wanted. */
export async function pane(page: Page, which: 'evidence' | 'timeline') {
  const name = which === 'evidence' ? 'What you’ve been told' : 'Timeline';
  const shown = page.getByRole('navigation', { name: 'Show' }).getByRole('button', { name });
  if (await shown.isVisible()) await shown.click();
}

export type Tab = 'Statements' | 'Events' | 'Clocks';

/** Opens one of the three lists, and gives it back. A statement half written stays open. */
export async function tab(page: Page, name: Tab) {
  await pane(page, 'evidence');
  const chosen = page.getByRole('tab', { name: new RegExp(`^${name}`) });
  if ((await chosen.getAttribute('aria-selected')) !== 'true') await chosen.click();
  return region(page, name);
}

export async function caseMenu(page: Page) {
  if ((await page.locator('#case').getAttribute('aria-expanded')) !== 'true') await page.locator('#case').click();
  return page.locator('#case-menu');
}

/** Opens a sample, answering the question asked when it takes the place of something. */
export async function sample(page: Page, title: RegExp) {
  if (await starting(page).isVisible()) return page.getByRole('button', { name: title }).click();
  await (await caseMenu(page)).getByRole('button', { name: title }).click();
  await button(dialog(page), 'Open the sample').click();
}

/** Chooses a file, and answers the question asked when it takes the place of something. */
export async function openFile(page: Page, text: string, name = 'case.json') {
  const first = await starting(page).isVisible();
  if (!first) await caseMenu(page);
  await page.getByLabel('Open a file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
  if (!first) await button(dialog(page), 'Open').click();
  await expect(timeline(page).or(region(page, 'What you’ve been told')).first()).toBeVisible();
}

export async function newCase(page: Page) {
  await button(await caseMenu(page), 'New case').click();
  await button(dialog(page), 'Start a new case').click();
  await expect(starting(page)).toBeVisible();
}

export async function saveFile(page: Page) {
  const download = page.waitForEvent('download');
  await button(await caseMenu(page), 'Save to a file').click();
  return download;
}

export async function addEvent(page: Page, name: string) {
  if (!(await starting(page).isVisible())) await tab(page, 'Events');
  await page.locator('#new-event').fill(name);
  await button(page, 'Add event').click();
}

export async function addClock(page: Page, name: string) {
  await tab(page, 'Clocks');
  await page.locator('#new-clock').fill(name);
  await button(page, 'Add clock').click();
}

/** Opens a clock from its list. */
export async function inspect(page: Page, clock: string) {
  const clocks = await tab(page, 'Clocks');
  await button(clocks, clock).click();
}

export async function explain(page: Page, event: string) {
  await pane(page, 'timeline');
  await button(page, `Explain ${event}`).click();
}

/** The form for a new statement, opened if it is not. */
export async function compose(page: Page) {
  await tab(page, 'Statements');
  const form = region(page, 'Add statement');
  if (!(await form.isVisible())) await page.locator('#write').click();
  await expect(form).toBeVisible();
  return form;
}

export async function edit(page: Page, id: string) {
  await tab(page, 'Statements');
  await button(page, `Edit statement ${id}`).click();
  return page.getByRole('form', { name: `Edit ${id}`, exact: true });
}

/** Says what sort of statement it is: first what it is about, then how it is put. */
export async function choose(form: Locator, kind: RelationKind) {
  await button(form, GROUPS[groupOf(kind)]!.name).click();
  await form.locator('[data-kind]').selectOption(kind);
}

/** The events of a relation, in the order the engine keeps them. */
export const a = (form: Locator) => form.locator('[data-list="a"]');
export const b = (form: Locator) => form.locator('[data-list="b"]');
export const least = (form: Locator) => form.getByLabel('At least, minutes');
export const most = (form: Locator) => form.getByLabel('At most, minutes');

/** Switches a statement off from the contradiction being shown. */
export async function switchOff(page: Page, id: string) {
  const shown = contradictions(page);
  if (!(await button(shown, `Switch off ${id}`).isVisible())) await shown.getByText('Switch one off without looking first').click();
  await button(shown, `Switch off ${id}`).click();
}

/** Looks at something, then puts the view and focus back as they were. */
async function lookAt(page: Page, look: () => Promise<void>) {
  const nav = page.getByRole('navigation', { name: 'Show' });
  const evidence = (await nav.isVisible()) && (await nav.locator('[aria-pressed="true"]').textContent())!.includes('told');
  const focused = await page.evaluate(() => document.activeElement?.id ?? '');
  await pane(page, 'timeline');
  await button(timeline(page), 'Table').click();
  await look();
  await button(timeline(page), 'Graph').click();
  if (evidence) await pane(page, 'evidence');
  if (focused) await page.locator(`[id="${focused}"]`).focus();
}

export const timesRow = (page: Page, event: string) =>
  region(page, 'Possible times').getByRole('row', { name: new RegExp(`^${event}`) });

/** What the table of possible times says of an event. */
export const expectTimes = (page: Page, event: string, text: string | RegExp) =>
  lookAt(page, () => expect(timesRow(page, event)).toContainText(text));
export const expectNotTimes = (page: Page, event: string, text: string | RegExp) =>
  lookAt(page, () => expect(timesRow(page, event)).not.toContainText(text));
export const expectNoRow = (page: Page, event: string) => lookAt(page, () => expect(timesRow(page, event)).toHaveCount(0));

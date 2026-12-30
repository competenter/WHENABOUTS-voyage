import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit, type Locator, type Page } from '@playwright/test';
import { build, preview } from 'vite';

const out = process.env.OUT ?? 'docs/evidence/stage-13';
const shots = join(out, 'screenshots');
mkdirSync(shots, { recursive: true });

await build({ logLevel: 'warn' });
const server = await preview({ preview: { port: 4329, strictPort: true, host: '127.0.0.1' } });
const url = 'http://127.0.0.1:4329';
const engine = process.env.BROWSER === 'webkit' ? 'webkit' : 'chrome';
const browser =
  engine === 'webkit' ? await webkit.launch({ executablePath: process.env.WEBKIT }) : await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const problems: string[] = [];
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(`console ${m.type()}: ${m.text()}`));

const log: string[] = [`Engine: ${engine} ${browser.version()}`];
const region = (name: string | RegExp, on: Page = page) => on.getByRole('region', { name, exact: typeof name === 'string' });
const button = (name: string, scope: Page | Locator = page) => scope.getByRole('button', { name, exact: true });
const pick = (scope: Locator, name: string) => scope.getByRole('combobox', { name, exact: true });
const form = () => region('Add statement');
const clocksPanel = () => region('Clocks');
const note = (step: string, text = '') => log.push(`\n## ${step}\n${text.replace(/\n{2,}/g, '\n').trim()}`);
const read = async (step: string, target: Locator) => note(step, await target.innerText());
const shot = async (target: Locator, name: string) => {
  // WebKit screenshots inject a style that the page's security policy refuses.
  if (engine === 'chrome') await target.screenshot({ path: join(shots, `${name}.png`) });
};
const event = async (name: string) => {
  await region('Events').getByLabel('New event').fill(name);
  await button('Add event', region('Events')).click();
};
const save = () => button('Add statement', form()).click();
const windows = () => region('Calculated windows');
const changes = () => page.locator('p.changes').innerText();

await page.goto(url);
await read('First visit', page.locator('body'));
await shot(page.locator('body'), '01-first-visit');

// Every sample, and what each says at once.
const samples = [
  /Try the sample: The lantern festival/,
  /^The greenhouse/,
  /^The missing teapot/,
  /^The model railway show/,
  /^The prize marrow/,
];
for (const [i, title] of samples.entries()) {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: title }).click();
  const conflict = region('Contradictions');
  const warnings = (await conflict.count()) ? await conflict.innerText() : 'no contradiction';
  note(`Sample ${i + 1} ${title.source}`, `${await changes()}\n${warnings}\n\n${await windows().innerText()}`);
  await shot(page.locator('body'), `02-sample-${i + 1}`);
}

// A case of one's own.
await page.evaluate(() => localStorage.clear());
await page.reload();
await event('Door');
await read('After the first event', page.locator('main'));
await event('Van');
await event('Lights');
await event('Camera put right');
await event('Door');
await read('A second event called Door', region('Events'));

const add = form();
await pick(add, 'Type').selectOption('at');
await save();
await read('Saving an empty statement', add);
await pick(add, 'Event A').selectOption({ label: 'Door' }).catch(async () => pick(add, 'Event').selectOption({ label: 'Door' }));
await add.getByLabel(/^Time/).fill('09:00');
await save();
await pick(add, 'Type').selectOption('between');
await pick(add, 'Event A').selectOption({ label: 'Door' });
await pick(add, 'Event B').selectOption({ label: 'Van' });
await add.getByLabel('X (minutes)').fill('10');
await add.getByLabel('Y (minutes)').fill('20');
await add.getByLabel(/In your words/).fill('The van came ten to twenty minutes after the door');
await save();
await read('Two statements', windows());

// Edit, disable, delete.
await button('Edit statement s2').click();
const editor = page.getByRole('form', { name: /s2/ }).or(page.locator('.editor, form[aria-label*="s2"]')).first();
await page.getByLabel('Y (minutes)').first().fill('30');
await button('Save changes').click();
await read('s2 edited', windows());
await page.getByRole('checkbox', { name: /s2/ }).first().uncheck();
await read('s2 switched off', windows());
await button('Undo').click();
await read('Undone', windows());
await button('Delete statement s2').click();
note('Delete s2', `${await changes()}`);
await button('Undo').click();
note('Undo the deletion', `${await changes()}`);

// Clocks: a fixed one.
await clocksPanel().getByLabel('New clock').fill('Camera');
await button('Add clock', clocksPanel()).click();
await pick(add, 'Type').selectOption('reading');
await pick(add, 'Clock').selectOption({ label: 'Camera' });
await pick(add, 'Event').selectOption({ label: 'Lights' });
await add.getByLabel('Shown time (HH:MM)').fill('14:00');
await save();
await read('A reading of a clock of unknown error', windows());
await pick(add, 'Type').selectOption('calibration');
await pick(add, 'Clock').selectOption({ label: 'Camera' });
await add.getByLabel('Shown time (HH:MM)').fill('09:08');
await add.getByLabel('True time, from (HH:MM)').fill('09:00');
await add.getByLabel('True time, to (HH:MM)').fill('09:00');
await save();
await read('After a check of the clock', windows());
await button('Inspect clock Camera').click();
const about = page.getByRole('group', { name: 'About Camera', exact: true });
await read('The clock inspected', about);
await shot(about, '03-fixed-clock');

// Drifting.
const drift = page.getByRole('form', { name: 'Drift of Camera' }).or(page.getByRole('group', { name: 'Drift of Camera' }));
await drift.getByRole('combobox').first().selectOption({ index: 1 });
await drift.getByRole('spinbutton').or(drift.getByRole('textbox')).first().fill('30');
await read('Drift being entered', drift);
await button('Save drift').click();
await read('With up to 30 units of drift', about);
await read('Windows with drift', windows());
await shot(about, '04-drifting-clock');

// A reset, through its form: at an event already there, readings placed, and
// the clock set by a trusted one.
await button('It was reset or put right', about).click();
const reset = page.getByRole('form', { name: /^Reset or put right/ });
await read('The reset form, blank', reset);
await shot(reset, '05-reset-form-blank');
await pick(reset, 'The moment it happened').selectOption({ label: 'Camera put right' });
await reset.getByRole('radio', { name: /can be trusted/ }).check();
await button('Save the reset', reset).click();
await read('Saving with the tolerance and sides not given', reset);
await reset.getByLabel('Right afterwards to within (minutes)').fill('1');
for (const group of await reset.getByRole('radiogroup').all()) {
  const label = (await group.getAttribute('aria-label'))!;
  const answer = group.getByRole('radio', { name: /^After/i });
  const before = group.getByRole('radio', { name: /^Before/i });
  // s4 is the reading of Lights, after the reset; the check was before it.
  await (label === 'Side of s3' ? answer : before).check();
}
await shot(reset, '06-reset-form-filled');
await button('Save the reset', reset).click();
await page.waitForTimeout(200);
await read('After saving the reset', clocksPanel());
await read('Windows after the reset', windows());
await shot(clocksPanel(), '07-after-reset');

// A stated time of the reset, which is consistent with everything else.
await pick(add, 'Type').selectOption('at');
await pick(add, 'Event A').selectOption({ label: 'Camera put right' });
await add.getByLabel(/^Time/).fill('12:00');
await save();
await read('Reset dated 12:00', windows());

// A contradiction at a reset: the stored version 4 case, with one reading filed
// on the wrong side.
const wrongSide = JSON.parse(readFileSync('tests/fixtures/v4-case.json', 'utf8'));
const moved = wrongSide.statements.find((s: { id: string }) => s.id === 's7');
delete moved.relation.epoch;
moved.description = moved.description.replace('camera after', 'camera before');
await page.locator('#import').setInputFiles({ name: 'misfiled.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(wrongSide)) });
await page.getByRole('button', { name: /^Load \d+ events?$/ }).click();
await button('Click again to replace your data').click();
note('Misfiled case imported', await changes());
const contradictions = region('Contradictions');
if (await contradictions.count()) {
  await read('Contradiction at the reset', contradictions);
  await shot(contradictions, '08-reset-contradiction');
  await button('Explore possible mistakes').first().click();
  const whatIf = region('Possible mistakes');
  await read('Suspects', whatIf);
  await shot(whatIf, '09-suspects');
  const previews = whatIf.getByRole('button', { name: /^Preview without / });
  for (let i = 0; i < (await previews.count()); i++) {
    const name = (await previews.nth(i).innerText()).replace('Preview without ', '');
    await previews.nth(i).click();
    const result = region(`What if ${name} were wrong`);
    await result.getByRole('table').first().waitFor();
    await read(`Preview without ${name}`, result);
    const whys = result.getByRole('button', { name: /^Why\? / });
    if (await whys.count()) {
      await whys.first().click();
      const why = result.getByRole('group', { name: /^Why: / }).first();
      for (const summary of await why.locator('summary').all()) await summary.click();
      await read(`Why, without ${name}`, why);
      await shot(why, `10-why-without-${name}`);
    }
  }
  // Another case while the panel is open: nothing of it may carry over.
  await button('The missing teapot (contradiction)').click();
  await button('Click again to replace your data').click();
  note('Another case opened while a preview and explanation were open', `what-if regions: ${await region(/^What if /).count()}, explanations: ${await page.getByRole('group', { name: /^Why: / }).count()}, panel: ${await region('Possible mistakes').count()}`);
  await button('Undo').click();
  note('Undone back', `what-if regions: ${await region(/^What if /).count()}, explanations: ${await page.getByRole('group', { name: /^Why: / }).count()}, panel: ${await region('Possible mistakes').count()}`);

  // Applying a preview, and taking it back.
  if (!(await region('Possible mistakes').count())) await button('Explore possible mistakes').first().click();
  const first = region('Possible mistakes').getByRole('button', { name: /^Preview without / }).last();
  const id = (await first.innerText()).replace('Preview without ', '');
  await first.click();
  await button(`Switch off ${id} in my case`).click();
  await read('A preview applied', page.locator('main > :is(section, div)').first());
  note('Change line', await changes());
  await button('Undo').first().click();
  note('Applied preview undone', await changes());
}

// Redo and undo by keyboard.
await page.locator('body').click({ position: { x: 5, y: 5 } });
await page.keyboard.press('ControlOrMeta+z');
note('Keyboard undo', await changes());
await page.keyboard.press('ControlOrMeta+Shift+z');
note('Keyboard redo', await changes());

// Reload: the case is kept, undo history is not.
const before = await page.evaluate(() => localStorage.getItem('whenabouts.v1'));
await page.reload();
note('After reload', `same saved text: ${before === (await page.evaluate(() => localStorage.getItem('whenabouts.v1')))}; Undo enabled: ${await button('Undo').isEnabled()}`);

// Export, start over, import.
const [download] = await Promise.all([page.waitForEvent('download'), button('Export JSON').click()]);
const exported = readFileSync(await download.path(), 'utf8');
note('Exported', `${download.suggestedFilename()}, ${exported.length} bytes, version ${JSON.parse(exported).version}`);
await button('New case').click();
note('New case, first click', await page.getByRole('toolbar').innerText());
await button('Click again to start over').click();
note('New case', `${await changes()}; empty screen: ${await region('Getting started').count()}`);
const choose = (name: string, content: string | Buffer) =>
  page.locator('#import').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });
await choose('case.json', exported);
const load = page.getByRole('button', { name: /^Load \d+ events?$/ });
note('Import offered', await page.getByRole('toolbar').innerText());
await load.click();
const again = await page.evaluate(() => localStorage.getItem('whenabouts.v1'));
note('Imported', `${await changes()}; saved text equals the export: ${JSON.stringify(JSON.parse(again!)) === JSON.stringify(JSON.parse(exported))}`);

// Damaged and hostile files: each must be refused and the case left as it was.
const whole = JSON.parse(exported);
const bad: [string, string | Buffer][] = [
  ['empty file', ''],
  ['not JSON', 'hello'],
  ['cut short', exported.slice(0, exported.length / 2)],
  ['some other JSON', '{"a":1}'],
  ['an array', '[]'],
  ['null', 'null'],
  ['a later version', JSON.stringify({ ...whole, version: 99 })],
  ['an unknown statement type', JSON.stringify({ ...whole, statements: [{ ...whole.statements[0], relation: { kind: 'sometime' } }] })],
  ['a missing event', JSON.stringify({ ...whole, events: whole.events.slice(1) })],
  ['a prototype key', exported.replace('{', '{"__proto__":{"polluted":true},')],
  ['markup in a name', JSON.stringify({ ...whole, events: whole.events.map((e: { name: string }, i: number) => (i === 0 ? { ...e, name: '<img src=x onerror=alert(1)>' } : e)) })],
  ['bytes that are not text', Buffer.from([0xff, 0xfe, 0x00, 0x81])],
  ['too large', Buffer.alloc(6_000_000, 32)],
];
for (const [name, content] of bad) {
  await choose('bad.json', content);
  await page.waitForTimeout(100);
  const alert = page.getByRole('alert');
  const offered = await load.count();
  const unchanged = again === (await page.evaluate(() => localStorage.getItem('whenabouts.v1')));
  note(`Import: ${name}`, `${(await alert.count()) ? await alert.innerText() : '(no error shown)'}; offered to load: ${offered > 0}; case unchanged: ${unchanged}`);
}

// A good file after a bad one.
await choose('case.json', exported);
note('A good file after bad ones', `error still shown: ${await page.getByRole('alert').count()}; offered: ${await load.count()}`);

// Damaged saved data.
await page.evaluate(() => localStorage.setItem('whenabouts.v1', '{"format":"whenabouts",'));
await page.reload();
await read('Damaged saved data', page.locator('body'));
await shot(page.locator('body'), '11-damaged-storage');
await event('Fresh');
note('After working again', `backup kept: ${(await page.evaluate(() => localStorage.getItem('whenabouts.v1.rejected'))) !== null}; backup button: ${await page.getByRole('button', { name: 'Download unreadable backup' }).count()}`);

// Two tabs.
const other = await context.newPage();
await other.goto(url);
await other.getByLabel('New event').fill('From the second tab');
await other.getByRole('button', { name: 'Add event' }).click();
await page.bringToFront();
await event('From the first tab');
await read('The tab that fell behind', page.locator('body'));
await shot(page.locator('body'), '12-two-tabs');

// Why a gap is what it is, renaming, and removing a clock and a reset.
await other.close();
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.getByRole('button', { name: /^The missing teapot/ }).click();
await button('Explore possible mistakes').first().click();
await button('Preview without s1').click();
await button('Why? Alarm raised after Teapot vanishes').click();
const gap = page.locator('.explanation').first();
await gap.locator('summary').first().click();
await read('Why a listed gap is what it is', gap);

await button('Rename event Alarm raised').click();
await page.keyboard.press('ControlOrMeta+a');
await page.keyboard.type('Bell rung');
await page.keyboard.press('Enter');
note('Rename an event', `${await changes()}\npreview still open: ${await page.locator('.hypothetical').count()}\n${await windows().innerText()}`);

await page.evaluate(() => localStorage.clear());
await page.reload();
await page.getByRole('button', { name: /^The model railway show/ }).click();
await button('Delete clock Hall camera').click();
note('Delete a clock', `${await changes()}\n${await clocksPanel().innerText()}`);
await button('Undo').click();
note('Undo deleting the clock', `${await changes()}\n${await windows().innerText()}`);

await page.locator('#import').setInputFiles('tests/fixtures/v4-case.json');
await page.getByRole('button', { name: /^Load \d+ events?$/ }).click();
// A case that has been changed is only replaced on a second click.
const replace = button('Click again to replace your data');
if (await replace.count()) await replace.click();
await button('Inspect clock Gate camera').click();
await button('Remove the reset at Camera put right').click();
const removal = page.getByRole('group', { name: 'Removing this reset would:' });
await read('What removing a reset would do', removal);
await removal.getByRole('button', { name: 'Remove the reset', exact: true }).click();
note('Reset removed', `${await changes()}\n${await windows().innerText()}`);
await button('Undo').click();
note('Undo the removal', `${await changes()}\n${await windows().innerText()}`);

note('Errors and warnings from the page', problems.join('\n') || 'none');
writeFileSync(join(out, `walkthrough-log-${engine}.txt`), log.join('\n') + '\n');
await browser.close();
await server.close();

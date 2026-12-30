import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** Words the interface no longer uses, each with what it says now. */
const REPLACED: [RegExp, string][] = [
  [/calculated windows/i, 'possible times'],
  [/\b(un)?anchored (to|event|group)/i, 'tied to the clock'],
  [/\bDisable\b|\bUntick\b/, 'switch off'],
  [/\bEvent [AB]\b/, 'first event, second event'],
  [/In your words/, 'What were you told?'],
  [/Preview without|[Pp]ossible mistakes/, 'What if'],
  [/>\s*Commit\b|'Commit'/, 'Keep this time'],
  [/(Export|Import) JSON/, 'Save to a file, Open a file'],
  [/Click again to/, 'a question in a dialog'],
  [/is inconsistent|not used\b/, 'not in use'],
  [/Guided tour/i, 'Tutorial'],
];

const read = (folder: string) => {
  const url = new URL(`../src/${folder}/`, import.meta.url);
  return readdirSync(url)
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => {
      const text = readFileSync(new URL(file, url), 'utf8');
      return [`${folder}/${file}`, text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')] as const;
    });
};

it.each(REPLACED)('no longer says %s', (word) => {
  const found = [...read('ui'), ...read('interaction')].filter(([, text]) => word.test(text)).map(([file, text]) => `${file}: ${text.match(word)![0]}`);
  expect(found).toEqual([]);
});

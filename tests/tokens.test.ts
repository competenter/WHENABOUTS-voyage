import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const UI = new URL('../src/ui/', import.meta.url);
const tokens = new Map<string, [string, string]>(
  [...readFileSync(new URL('tokens.css', UI), 'utf8').matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)].map((m) => [m[1]!, [m[2]!, m[3]!]]),
);

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
};

const GROUNDS = ['ground', 'surface', 'sunk'];
/** What is read as words, and what it is read on. */
const TEXT: [string, string[]][] = [
  ['ink', [...GROUNDS, 'wash', 'possible-fill', 'clash-fill', 'suppose-fill']],
  ['ink-2', [...GROUNDS, 'wash', 'clash-fill', 'suppose-fill']],
  ['ink-3', GROUNDS],
  ['possible', ['surface', 'sunk', 'wash']],
  ['clash', ['surface', 'sunk', 'clash-fill']],
  ['suppose-text', ['surface', 'sunk', 'suppose-fill']],
];
/** Marks that mean something, and what they are drawn on. */
const MARKS: [string, string[]][] = [
  ['edge', GROUNDS],
  ['possible', GROUNDS],
  ['early', ['surface', 'sunk']],
  ['late', ['surface', 'sunk']],
  ['used', ['surface', 'sunk']],
  ['clash', GROUNDS],
  ['suppose', ['surface', 'sunk']],
];

describe.each([['light', 0], ['dark', 1]] as const)('the %s colours', (_, theme) => {
  const of = (name: string) => tokens.get(name)![theme];
  it.each(TEXT.flatMap(([ink, on]) => on.map((ground) => [ink, ground])))('can be read: %s on %s', (ink, ground) => {
    expect(contrast(of(ink!), of(ground!))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(MARKS.flatMap(([mark, on]) => on.map((ground) => [mark, ground])))('can be made out: %s on %s', (mark, ground) => {
    expect(contrast(of(mark!), of(ground!))).toBeGreaterThanOrEqual(3);
  });
});

it('are the only colours in the interface', () => {
  const stray = readdirSync(UI)
    .filter((file) => file !== 'tokens.css')
    .flatMap((file) => {
      const text = readFileSync(new URL(file, UI), 'utf8');
      return [...text.matchAll(/(?<![&\w-])#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3})\b(?![-\w])|\brgba?\(|\bhsla?\(/gi)].map((m) => `${file}: ${m[0]}`);
    });
  // An id that happens to be spelt with the letters of a hex number.
  expect(stray.filter((s) => !/#add$/.test(s))).toEqual([]);
});

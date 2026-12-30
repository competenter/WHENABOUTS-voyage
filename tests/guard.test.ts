import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// fast-check 5's assert() returns a promise even for synchronous properties. An
// un-awaited one lets its test pass while the property is failing.
describe('test suite guard', () => {
  it('awaits every property assertion', () => {
    const dir = new URL('./', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.test.ts') && f !== 'guard.test.ts')) {
      const source = readFileSync(new URL(file, dir), 'utf8');
      expect(source.match(/(?<!await )fc\.assert\(/g), file).toBeNull();
    }
  });
});

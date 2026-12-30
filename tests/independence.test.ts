import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('engine independence', () => {
  it('imports nothing from outside src/engine', () => {
    const root = new URL('../src/engine/', import.meta.url);
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(8);
    for (const file of files) {
      const url = new URL(file, root);
      for (const [, specifier] of readFileSync(url, 'utf8').matchAll(/from '([^']+)'/g)) {
        expect(specifier, file).toMatch(/^\./);
        expect(new URL(specifier!, url).href.startsWith(root.href), `${file}: ${specifier}`).toBe(true);
      }
    }
  });
});

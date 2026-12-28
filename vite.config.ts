import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// Production only (the dev server needs inline scripts). connect-src 'none'
// makes the browser enforce "no external APIs".
const contentSecurityPolicy: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'; connect-src 'none'" },
    },
  ],
};

export default defineConfig({
  plugins: [react(), contentSecurityPolicy],
  // A small file put inside the page as a data: address would be refused by the policy above.
  build: { assetsInlineLimit: 0 },
  test: { include: ['tests/**/*.test.ts'] },
});

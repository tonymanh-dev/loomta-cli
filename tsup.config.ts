import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  clean: true,
  minify: false,
  sourcemap: false,
  // Prepend a shebang so the published `dist/index.js` is directly executable
  // as the `loomta` bin.
  banner: {
    js: '#!/usr/bin/env node',
  },
});

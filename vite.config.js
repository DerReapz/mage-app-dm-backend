import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The blank pages of the sheets are part of the app, as in Mage Player: an edition's artwork.js
// reads its own pictures while the app is built.
const sheetPages = {
  name: 'sheet-paper',
  enforce: 'pre',
  async load(id) {
    if (!/\/src\/editions\/[^/]+\/artwork\.js$/.test(id)) return;
    const folder = dirname(id);
    for (const file of await readdir(folder)) if (file.endsWith('.png')) this.addWatchFile(join(folder, file));
    return Object.entries(await import(pathToFileURL(id)))
      .map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};`).join('\n');
  },
};

export default defineConfig({
  plugins: [react(), sheetPages],
  build: { outDir: 'dist', target: 'es2020' },
  server: { host: true },
});

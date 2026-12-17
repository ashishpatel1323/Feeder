// Builds the page helper's scripts (web/src/extension) into web/extension: sync.js (loaded by
// background.js), page.js (every web page) and panel.js (the side panel). Each is one
// self-contained file. Run `npm run build:extension` after changing them, or the lib modules they
// use (lib/zim/marks.ts, lib/comments.ts…), and commit the output, like the Android ZIM script.
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const out = fileURLToPath(new URL('../extension', import.meta.url))
for (const name of ['sync', 'page', 'panel']) {
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir: out,
      emptyOutDir: false,
      target: 'chrome116',
      sourcemap: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL(`../src/extension/${name}.ts`, import.meta.url)),
        formats: ['iife'],
        name: `feederPageHelper_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  })
  console.log(`Built extension/${name}.js`)
}

// Builds the page helper's scripts (web/src/extension) into web/extension: sync.js (loaded by
// background.js), page.js (every web page) and panel.js (the side panel). Each is one
// self-contained file. Run `npm run build:extension` after changing them, or the lib modules they
// use (lib/zim/marks.ts, lib/comments.ts…), and commit the output, like the Android ZIM script.
//
// It also builds read aloud (src/extension/speech, formerly the ashish-speechify extension):
// speech-bg.js (loaded by background.js), speech.js (put into a page when reading starts),
// offscreen.js (the voice engine), options.js (its settings page) and tts.worker.js (the Kokoro
// voice), and copies ONNX Runtime's WebAssembly files into extension/ort (extensions may not load
// code from a CDN). tts.worker.js and ort/ are large and not committed: this script and
// zip-extension.mjs make them. --test builds a copy with a fake voice, for src/extension/speech/test.
//
// `--voice` builds only tts.worker.js and ort/ (zip-extension.mjs runs that when they're missing).
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as esbuild } from 'esbuild'
import { build } from 'vite'

const test = process.argv.includes('--test')
const voiceOnly = process.argv.includes('--voice')
const extension = fileURLToPath(new URL('../extension', import.meta.url))
// --test builds a copy of the extension in a temp folder (printed), never over the real one
const out = test ? join(tmpdir(), 'feeder-page-helper-test') : extension
if (test) {
  rmSync(out, { recursive: true, force: true })
  cpSync(extension, out, { recursive: true, filter: (f) => !f.includes('/ort') && !f.endsWith('tts.worker.js') })
}
const src = (p) => fileURLToPath(new URL(`../src/extension/${p}`, import.meta.url))

async function one(entry, name) {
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
      lib: { entry: src(entry), formats: ['iife'], name: `feederPageHelper_${name}`, fileName: () => `${name}.js` },
    },
  })
  console.log(`Built extension/${name}.js`)
}

// Read aloud is built with esbuild, as in the old extension: Vite's library mode would inline the
// voice runtime's WebAssembly into tts.worker.js (60 MB instead of 2 MB)
const speech = (entryPoints, format, extra = {}) =>
  esbuild({
    entryPoints,
    outdir: out,
    format,
    bundle: true,
    minify: !test,
    sourcemap: test ? 'inline' : false,
    target: 'chrome116',
    logLevel: 'warning',
    legalComments: 'none',
    define: { __TEST__: String(test) },
    platform: 'browser',
    mainFields: ['browser', 'module', 'main'],
    ...extra,
  })

if (!voiceOnly) {
  for (const name of ['sync', 'page', 'panel']) await one(`${name}.ts`, name)
  // background.js loads speech-bg.js with importScripts, so it's a plain script like sync.js
  await speech({ 'speech-bg': src('speech/background.ts'), speech: src('speech/content/index.ts') }, 'iife')
  await speech({ offscreen: src('speech/offscreen.ts'), options: src('speech/options.ts') }, 'esm')
  console.log('Built extension/speech-bg.js, speech.js, offscreen.js, options.js')
}
await speech({ 'tts.worker': src(test ? 'speech/fake.worker.ts' : 'speech/tts.worker.ts') }, 'esm')
console.log('Built extension/tts.worker.js')

// The WebAssembly runtime the voice model needs
const ortDir = fileURLToPath(new URL('../node_modules/onnxruntime-web/dist/', import.meta.url))
mkdirSync(`${out}/ort`, { recursive: true })
for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  if (existsSync(ortDir + f)) cpSync(ortDir + f, `${out}/ort/${f}`)
  else console.warn(`Missing ${ortDir + f}: the natural voice won't load`)
}
console.log('Copied extension/ort')
if (test) console.log(`Test build: ${out}`)

// Packs web/extension into public/feeder-page-helper.zip (served by the app, linked from the
// Web page pane). A plain "stored" zip: no compression library needed (the big files, the voice's
// WebAssembly, are compressed already).
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = new URL('../extension/', import.meta.url).pathname
const out = new URL('../public/feeder-page-helper.zip', import.meta.url).pathname

const table = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// Read aloud's voice (tts.worker.js and ort/) isn't committed: build it when it's missing
if (!existsSync(join(dir, 'tts.worker.js')) || !existsSync(join(dir, 'ort'))) {
  execFileSync(process.execPath, [new URL('./build-extension.mjs', import.meta.url).pathname, '--voice'], { stdio: 'inherit' })
}

// Files, and the ort folder: Chrome adds a _metadata folder when this folder is loaded unpacked
const list = (sub) =>
  readdirSync(join(dir, sub))
    .filter((f) => !f.startsWith('.') && !f.startsWith('_'))
    .flatMap((f) => (statSync(join(dir, sub, f)).isDirectory() ? list(join(sub, f)) : [join(sub, f)]))
const files = list('').sort()
const locals = []
const centrals = []
let offset = 0
for (const name of files) {
  const data = readFileSync(join(dir, name))
  const nameBuf = Buffer.from(`feeder-page-helper/${name}`)
  const crc = crc32(data)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt32LE(crc, 16)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  central.writeUInt32LE(offset, 42)
  locals.push(local, nameBuf, data)
  centrals.push(central, nameBuf)
  offset += 30 + nameBuf.length + data.length
}
const centralBuf = Buffer.concat(centrals)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054b50, 0)
end.writeUInt16LE(files.length, 8)
end.writeUInt16LE(files.length, 10)
end.writeUInt32LE(centralBuf.length, 12)
end.writeUInt32LE(offset, 16)
writeFileSync(out, Buffer.concat([...locals, centralBuf, end]))
console.log(`Wrote ${out} (${files.length} files)`)

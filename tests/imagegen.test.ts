import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// isolate the module's DATA_DIR before it is imported — store.ts reads the env at load time
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'odp-imagegen-'))
process.env.STORE_DIR = tmp

// seed a manifest + files BEFORE the module caches it
const imagesDir = path.join(tmp, 'images')
fs.mkdirSync(path.join(imagesDir, '2026-07'), { recursive: true })
const seeded = [
  {
    id: 'img-1',
    file: path.join('2026-07', 'img-1.png'),
    prompt: 'a red apple',
    model: 'x/z-image-turbo:latest',
    width: 1024,
    height: 1024,
    steps: 0,
    seed: 42,
    bytes: 4,
    durationMs: 54000,
    createdAt: 1000,
  },
  {
    id: 'img-2',
    file: path.join('2026-07', 'img-2.png'),
    prompt: 'a lighthouse',
    model: 'x/z-image-turbo:latest',
    width: 768,
    height: 1024,
    steps: 8,
    seed: 7,
    bytes: 4,
    durationMs: 51000,
    createdAt: 2000,
  },
]
fs.writeFileSync(path.join(imagesDir, 'manifest.json'), JSON.stringify(seeded))
for (const s of seeded) fs.writeFileSync(path.join(imagesDir, s.file), 'PNG!')

const { parseGenerateLine, pngWithText, crc32, canStartGeneration, listImages, deleteImage, imageFilePath, imagesCount } =
  await import('../server/imagegen')

// ---------- parseGenerateLine ----------

test('final line with base64 image is recognized', () => {
  const ev = parseGenerateLine(JSON.stringify({ model: 'x', image: 'aGVsbG8=' }))
  assert.deepEqual(ev, { kind: 'image', b64: 'aGVsbG8=' })
})

test('error lines surface the backend message', () => {
  const ev = parseGenerateLine(JSON.stringify({ error: 'model not found' }))
  assert.deepEqual(ev, { kind: 'error', message: 'model not found' })
})

test('progress shapes: step/steps, completed/total, fractional progress', () => {
  assert.deepEqual(parseGenerateLine('{"step":3,"steps":9}'), { kind: 'progress', step: 3, total: 9 })
  assert.deepEqual(parseGenerateLine('{"completed":5,"total":8}'), { kind: 'progress', step: 5, total: 8 })
  assert.deepEqual(parseGenerateLine('{"progress":0.5}'), { kind: 'progress', step: 50, total: 100 })
  // a step overshooting its total is clamped, not forwarded raw
  assert.deepEqual(parseGenerateLine('{"step":12,"steps":9}'), { kind: 'progress', step: 9, total: 9 })
})

test('unknown or malformed lines are harmless ticks', () => {
  assert.deepEqual(parseGenerateLine('not json at all'), { kind: 'tick' })
  assert.deepEqual(parseGenerateLine('{"status":"loading model"}'), { kind: 'tick' })
  assert.deepEqual(parseGenerateLine('{"image":""}'), { kind: 'tick' })
})

// ---------- PNG metadata ----------

test('crc32 matches the PNG reference value for "IEND"', () => {
  assert.equal(crc32(Buffer.from('IEND', 'latin1')), 0xae426082)
})

/** Minimal structurally valid PNG: signature + IHDR + IEND. */
function minimalPng(): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdrData = Buffer.alloc(13)
  ihdrData.writeUInt32BE(1, 0) // width
  ihdrData.writeUInt32BE(1, 4) // height
  ihdrData[8] = 8 // bit depth
  const ihdr = Buffer.alloc(4 + 4 + 13 + 4)
  ihdr.writeUInt32BE(13, 0)
  ihdr.write('IHDR', 4, 'latin1')
  ihdrData.copy(ihdr, 8)
  ihdr.writeUInt32BE(crc32(ihdr.subarray(4, 21)), 21)
  const iend = Buffer.alloc(12)
  iend.writeUInt32BE(0, 0)
  iend.write('IEND', 4, 'latin1')
  iend.writeUInt32BE(crc32(Buffer.from('IEND', 'latin1')), 8)
  return Buffer.concat([sig, ihdr, iend])
}

test('pngWithText inserts a valid iTXt chunk after IHDR with unicode intact', () => {
  const value = 'Ein Löwe im Schnee ❄️'
  const out = pngWithText(minimalPng(), 'prompt', value)
  // signature preserved
  assert.equal(out.readUInt32BE(0), 0x89504e47)
  // chunk sits right after IHDR (offset 33) and is typed iTXt
  const len = out.readUInt32BE(33)
  assert.equal(out.subarray(37, 41).toString('latin1'), 'iTXt')
  const data = out.subarray(41, 41 + len)
  assert.equal(data.subarray(0, 6).toString('latin1'), 'prompt')
  assert.equal(data.subarray(data.indexOf(0, 6 + 3) + 1 + 1).toString('utf8').includes('Löwe'), true)
  // CRC covers type + data and must verify
  const crc = out.readUInt32BE(41 + len)
  assert.equal(crc, crc32(out.subarray(37, 41 + len)))
  // file still ends with IEND
  assert.equal(out.subarray(out.length - 8, out.length - 4).toString('latin1'), 'IEND')
})

test('pngWithText leaves non-PNG data untouched', () => {
  const notPng = Buffer.from('definitely not a png, just bytes')
  assert.equal(pngWithText(notPng, 'prompt', 'x'), notPng)
})

// ---------- one-model rule ----------

test('canStartGeneration: chat busy or image busy blocks, idle allows', () => {
  assert.equal(canStartGeneration({ chatBusy: false, imageBusy: false }).ok, true)
  const chatBusy = canStartGeneration({ chatBusy: true, imageBusy: false })
  assert.equal(chatBusy.ok, false)
  assert.match(chatBusy.reason!, /chat model/i)
  const imageBusy = canStartGeneration({ chatBusy: false, imageBusy: true })
  assert.equal(imageBusy.ok, false)
  assert.match(imageBusy.reason!, /already being generated/i)
  // both busy: the image lock wins the message — it is the more specific state
  assert.equal(canStartGeneration({ chatBusy: true, imageBusy: true }).ok, false)
})

// ---------- manifest round-trip ----------

test('listImages returns newest first and counts match', () => {
  const all = listImages()
  assert.equal(all.length, 2)
  assert.equal(all[0].id, 'img-2')
  assert.equal(all[1].id, 'img-1')
  assert.equal(imagesCount(), 2)
})

test('imageFilePath resolves known ids and rejects unknown ones', () => {
  const p = imageFilePath('img-1')
  assert.ok(p && p.endsWith(path.join('2026-07', 'img-1.png')))
  assert.equal(imageFilePath('nope'), null)
  assert.equal(imageFilePath('../../etc/passwd'), null)
})

test('deleteImage removes the file and the manifest entry, once', () => {
  const target = imageFilePath('img-1')!
  assert.equal(fs.existsSync(target), true)
  assert.equal(deleteImage('img-1'), true)
  assert.equal(fs.existsSync(target), false)
  assert.equal(listImages().length, 1)
  assert.equal(deleteImage('img-1'), false) // already gone
  // the manifest on disk reflects the deletion
  const onDisk = JSON.parse(fs.readFileSync(path.join(imagesDir, 'manifest.json'), 'utf8')) as Array<{ id: string }>
  assert.deepEqual(
    onDisk.map((m) => m.id),
    ['img-2'],
  )
})

// ---------- generation slot (TOCTOU fix) ----------

test('reserveGeneration takes the slot synchronously and releases idempotently', async () => {
  const { reserveGeneration, isGenerating } = await import('../server/imagegen')
  assert.equal(isGenerating(), false)
  const release = reserveGeneration()
  assert.equal(isGenerating(), true)
  assert.throws(() => reserveGeneration(), /already being generated/i)
  release()
  assert.equal(isGenerating(), false)
  release() // double release must be harmless
  assert.equal(isGenerating(), false)
  const again = reserveGeneration() // slot is reusable after release
  assert.equal(isGenerating(), true)
  again()
})

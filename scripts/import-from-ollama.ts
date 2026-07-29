/**
 * Copy a model out of the local Ollama storage into ./models as a .gguf file.
 * Ollama stores model weights as GGUF blobs, so no conversion is needed —
 * and on APFS the copy is an instant clone that costs no extra disk space.
 *
 * Usage: npx tsx scripts/import-from-ollama.ts <ollama-tag> [output-name.gguf]
 * Example: npx tsx scripts/import-from-ollama.ts qwen3:14b
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tag = process.argv[2]
if (!tag) {
  console.error('Usage: npx tsx scripts/import-from-ollama.ts <ollama-tag> [output-name.gguf]')
  process.exit(1)
}

const [name, version = 'latest'] = tag.split(':')
const ollamaDir = process.env.OLLAMA_MODELS ?? path.join(os.homedir(), '.ollama', 'models')
const manifestPath = path.join(ollamaDir, 'manifests', 'registry.ollama.ai', 'library', name, version)

if (!fs.existsSync(manifestPath)) {
  console.error(`Manifest not found: ${manifestPath}\nIs "${tag}" pulled in Ollama? (ollama list)`)
  process.exit(1)
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
  layers: { mediaType: string; digest: string; size: number }[]
}
const layer = manifest.layers.find((l) => l.mediaType === 'application/vnd.ollama.image.model')
if (!layer) {
  console.error('No model layer found in the manifest — this tag has no GGUF weights.')
  process.exit(1)
}

const blobPath = path.join(ollamaDir, 'blobs', layer.digest.replace(':', '-'))
if (!fs.existsSync(blobPath)) {
  console.error(`Blob missing: ${blobPath}`)
  process.exit(1)
}

// sanity check: GGUF magic bytes
const fd = fs.openSync(blobPath, 'r')
const magic = Buffer.alloc(4)
fs.readSync(fd, magic, 0, 4, 0)
fs.closeSync(fd)
if (magic.toString('ascii') !== 'GGUF') {
  console.error(`Blob is not a GGUF file (magic: ${magic.toString('hex')}).`)
  process.exit(1)
}

// only a plain file name inside models/ — never a path that could escape it
const outName = path.basename(process.argv[3] ?? `${name.replace(/[^a-z0-9.]/gi, '-')}-${version}.gguf`)
if (!outName.toLowerCase().endsWith('.gguf')) {
  console.error(`Output name must end with .gguf (got "${outName}").`)
  process.exit(1)
}
const outDir = path.join(process.cwd(), 'models')
fs.mkdirSync(outDir, { recursive: true })
const outPath = path.join(outDir, outName)
if (fs.existsSync(outPath)) {
  console.error(`${outPath} already exists — delete it first or pass a different output name.`)
  process.exit(1)
}

console.log(`Copying ${(layer.size / 1e9).toFixed(1)} GB → ${outPath}`)
fs.copyFileSync(blobPath, outPath, fs.constants.COPYFILE_FICLONE)
console.log('Done. The app will list this model automatically.')

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PORTABLE_DIR_NAME, resolvePortableDirs } from '../electron/portable'

const exeMac = '/Volumes/SSD/BuettiMind.app/Contents/MacOS/BuettiMind'

function probe(dirs: string[], writable = true) {
  return {
    isDirectory: (p: string) => dirs.includes(p),
    isWritable: () => writable,
  }
}

test('portable mode activates when BuettiMind-Data sits next to the .app', () => {
  const dirs = resolvePortableDirs(exeMac, probe([`/Volumes/SSD/${PORTABLE_DIR_NAME}`]), 'darwin')
  assert.deepEqual(dirs, {
    dataDir: `/Volumes/SSD/${PORTABLE_DIR_NAME}/data`,
    modelsDir: `/Volumes/SSD/${PORTABLE_DIR_NAME}/models`,
  })
})

test('no folder, read-only folder, or translocated app → normal userData mode', () => {
  assert.equal(resolvePortableDirs(exeMac, probe([]), 'darwin'), null)
  assert.equal(resolvePortableDirs(exeMac, probe([`/Volumes/SSD/${PORTABLE_DIR_NAME}`], false), 'darwin'), null)
  const translocated = `/private/var/folders/ab/xy/T/AppTranslocation/1234/d/BuettiMind.app/Contents/MacOS/BuettiMind`
  assert.equal(resolvePortableDirs(translocated, probe([`/private/var/folders/ab/xy/T/${PORTABLE_DIR_NAME}`]), 'darwin'), null)
})

test('dev mode (Electron.app inside node_modules) simply finds no data folder', () => {
  const devExe = '/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
  assert.equal(resolvePortableDirs(devExe, probe([]), 'darwin'), null)
})

test('a mac path not shaped like an .app bundle stays in normal mode', () => {
  assert.equal(resolvePortableDirs('/usr/local/bin/something', probe(['/usr/local/BuettiMind-Data']), 'darwin'), null)
})

test('windows: the folder lives next to the executable', () => {
  const dirs = resolvePortableDirs(
    'E:\\Apps\\BuettiMind\\BuettiMind.exe',
    {
      isDirectory: (p: string) => p === `E:\\Apps\\BuettiMind\\${PORTABLE_DIR_NAME}`,
      isWritable: () => true,
    },
    'win32',
  )
  assert.deepEqual(dirs, {
    dataDir: `E:\\Apps\\BuettiMind\\${PORTABLE_DIR_NAME}\\data`,
    modelsDir: `E:\\Apps\\BuettiMind\\${PORTABLE_DIR_NAME}\\models`,
  })
})

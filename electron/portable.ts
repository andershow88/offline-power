/**
 * Portable data mode: when a folder named `BuettiMind-Data` sits NEXT to the
 * .app bundle, chats, settings, generated images and extra models live there —
 * so app + data travel together on an external drive. Without the folder the
 * app behaves exactly as before (userData). Kept free of Electron imports so
 * tests can exercise the resolution logic directly.
 */
import path from 'node:path'

export const PORTABLE_DIR_NAME = 'BuettiMind-Data'

export interface PortableDirs {
  /** replaces the userData data dir (STORE_DIR) */
  dataDir: string
  /** prepended to MODELS_DIRS — extra models on the drive win */
  modelsDir: string
}

export interface PortableProbe {
  isDirectory(p: string): boolean
  isWritable(p: string): boolean
}

/**
 * Resolve the portable data folder for this executable, or null when the app
 * should use its normal userData. Null whenever:
 * - the app runs translocated (macOS mounts quarantined apps read-only at a
 *   random path — a sibling folder can never be found there)
 * - no `BuettiMind-Data` folder exists next to the bundle
 * - the folder is not writable (e.g. a read-only drive)
 */
export function resolvePortableDirs(
  exePath: string,
  probe: PortableProbe,
  platform: NodeJS.Platform = process.platform,
): PortableDirs | null {
  // per-platform path rules, so the logic is testable on any host
  const P = platform === 'win32' ? path.win32 : path.posix
  if (exePath.includes(`${P.sep}AppTranslocation${P.sep}`)) return null
  let container: string
  if (platform === 'darwin') {
    // …/BuettiMind.app/Contents/MacOS/BuettiMind → the folder holding the .app
    const appBundle = P.resolve(exePath, '..', '..', '..')
    if (!appBundle.endsWith('.app')) return null
    container = P.dirname(appBundle)
  } else {
    // …/BuettiMind.exe (or linux binary) → its own folder
    container = P.dirname(exePath)
  }
  const dataRoot = P.join(container, PORTABLE_DIR_NAME)
  if (!probe.isDirectory(dataRoot) || !probe.isWritable(dataRoot)) return null
  return { dataDir: P.join(dataRoot, 'data'), modelsDir: P.join(dataRoot, 'models') }
}

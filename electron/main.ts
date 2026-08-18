import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow, app, dialog, session, shell } from 'electron'
import { resolvePortableDirs } from './portable'

let win: BrowserWindow | null = null

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

/**
 * True only for real loopback URLs. Must parse rather than prefix-match: in
 * "http://127.0.0.1:5175@example.com/" the loopback part is only the userinfo
 * and the actual host is example.com, so a startsWith() check would let it out.
 */
function isLoopbackUrl(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.username || url.password) return false
  return LOOPBACK_HOSTS.has(url.hostname)
}

/** Only loopback traffic and Electron's own internal schemes may leave the renderer. */
function lockDownNetwork(): void {
  const allowedScheme = new Set(['devtools:', 'blob:', 'data:', 'file:', 'chrome-extension:'])
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const { url } = details
    if (isLoopbackUrl(url)) {
      callback({})
      return
    }
    try {
      if (allowedScheme.has(new URL(url).protocol)) {
        callback({})
        return
      }
    } catch {
      /* malformed URL — fall through and block */
    }
    console.warn('[security] blocked outbound request:', url.slice(0, 200))
    callback({ cancel: true })
  })
}

function fatal(e: unknown): void {
  const message = e instanceof Error ? (e.stack ?? e.message) : String(e)
  console.error('[startup]', message)
  try {
    dialog.showErrorBox('BüttiMind could not start', message)
  } catch {
    /* dialog unavailable before ready */
  }
  app.exit(1)
}

async function start(): Promise<void> {
  // Display name only — app.setName() is deliberately NOT used: the internal
  // name keeps the userData folder (offlinedocumentpower) and with it every
  // existing chat, document, image and model.
  if (process.platform === 'darwin') {
    app.setAboutPanelOptions({ applicationName: 'BüttiMind - Local AI Studio' })
  }
  const userData = app.getPath('userData')
  // portable mode: a BuettiMind-Data folder next to the .app carries the data
  // (external-drive use) — without it, everything stays in userData as before
  const portable = resolvePortableDirs(app.getPath('exe'), {
    isDirectory: (p) => {
      try {
        return fs.statSync(p).isDirectory()
      } catch {
        return false
      }
    },
    isWritable: (p) => {
      try {
        fs.accessSync(p, fs.constants.W_OK)
        return true
      } catch {
        return false
      }
    },
  })
  const storeDir = portable ? portable.dataDir : path.join(userData, 'data')
  const userModels = path.join(userData, 'models')
  // 0o700: the store holds full document text — keep it readable only by this user
  fs.mkdirSync(storeDir, { recursive: true, mode: 0o700 })
  fs.mkdirSync(userModels, { recursive: true })
  if (portable) fs.mkdirSync(portable.modelsDir, { recursive: true })

  const bundledModels = app.isPackaged
    ? path.join(process.resourcesPath, 'models')
    : path.join(app.getAppPath(), 'models')

  process.env.STORE_DIR = storeDir
  process.env.MODELS_DIRS = [...(portable ? [portable.modelsDir] : []), userModels, bundledModels].join(path.delimiter)
  // the sd-cli image generator must live outside the asar to be executable
  process.env.SDCPP_DIR = app.isPackaged
    ? path.join(process.resourcesPath, 'sdcpp')
    : path.join(app.getAppPath(), 'vendor', 'sdcpp')

  lockDownNetwork()

  // imported only after the env vars are set — the server reads them at import time
  const serverMod = await import('../server/index')
  const storeMod = await import('../server/store')
  // flush is synchronous and idempotent — register it on every exit path so the
  // 250ms debounced store write can never be lost
  app.on('before-quit', () => storeMod.flush())
  app.on('quit', () => storeMod.flush())
  process.on('exit', () => storeMod.flush())

  // A STABLE port, not an ephemeral one: browser storage (theme, "don't show
  // again", sidebar width, …) is scoped to the exact origin including the port.
  // With a random port every launch the renderer forgot all UI settings. Try a
  // fixed uncommon port first, walk a few neighbors if occupied, and only then
  // fall back to ephemeral (settings would reset for that rare session).
  const PREFERRED_PORTS = [51735, 51736, 51737, 51738, 51739]
  const listenOn = (candidates: number[]): Promise<ReturnType<typeof serverMod.app.listen>> =>
    new Promise((resolve, reject) => {
      const tryNext = (i: number): void => {
        const port = i < candidates.length ? candidates[i] : 0
        const srv = serverMod.app.listen(port, '127.0.0.1')
        srv.once('listening', () => resolve(srv))
        srv.once('error', (err: NodeJS.ErrnoException) => {
          if (err.code === 'EADDRINUSE' && port !== 0) tryNext(i + 1)
          else reject(err)
        })
      }
      tryNext(0)
    })

  const server = await listenOn(PREFERRED_PORTS)
  {
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    const origin = `http://127.0.0.1:${port}`

    // macOS takes the icon from the app bundle; other platforms need it explicitly
    const iconPath = path.join(app.getAppPath(), 'build', 'icon.ico')
    const icon = process.platform !== 'darwin' && fs.existsSync(iconPath) ? iconPath : undefined

    win = new BrowserWindow({
      width: 1280,
      height: 840,
      title: 'BüttiMind - Local AI Studio',
      backgroundColor: '#18181b',
      icon,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    if (process.platform !== 'darwin') win.setMenuBarVisibility(false)

    // model output must never be able to navigate the app away from itself.
    // Origins are compared parsed, not by prefix, and redirects get the same
    // treatment because they never emit will-navigate.
    const staysInApp = (url: string): boolean => {
      try {
        return new URL(url).origin === origin
      } catch {
        return false
      }
    }
    win.webContents.on('will-navigate', (e, url) => {
      if (!staysInApp(url)) e.preventDefault()
    })
    win.webContents.on('will-redirect', (e, url) => {
      if (!staysInApp(url)) e.preventDefault()
    })
    win.webContents.setWindowOpenHandler(({ url }) => {
      const scheme = url.slice(0, url.indexOf(':') + 1)
      if (scheme === 'http:' || scheme === 'https:') void shell.openExternal(url)
      return { action: 'deny' }
    })

    win.loadURL(origin).catch(fatal)
    win.on('closed', () => {
      win = null
    })
  }
  server.on('error', fatal)
}

// a second instance would write the same store file and corrupt it
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })

  app.whenReady().then(start).catch(fatal)

  app.on('window-all-closed', () => {
    // quitting frees the model's RAM — this app has no reason to linger
    app.quit()
  })

  // terminal-initiated shutdowns must also run the before-quit flush
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => app.quit())
  }
}

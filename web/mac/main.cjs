// Feeder for Mac: the web app in its own window, with a built-in server on 127.0.0.1
// (feed fetching, sync proxy, yt-dlp video saving). Data lives in this app's own storage.
const { app, BrowserWindow, Menu, session, shell } = require('electron')
const path = require('node:path')
const os = require('node:os')

// A fixed port keeps the same origin, so the app's saved articles and settings stay put
const PORT = Number(process.env.FEEDER_PORT) || 47815
const ORIGIN = `http://127.0.0.1:${PORT}`

// Apps started from Finder get a bare PATH: add the usual places of yt-dlp and ffmpeg
const home = os.homedir()
process.env.PATH = [`${home}/.local/bin`, `${home}/homebrew/bin`, '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(':')
// No database here: sync goes through the deployed Feeder sync server
process.env.SYNC_UPSTREAM = process.env.SYNC_UPSTREAM || 'https://feeder-web-snowy.vercel.app'

if (!app.requestSingleInstanceLock()) app.quit()

let win = null
let authWin = null

const DROPBOX_AUTHORIZE = 'https://www.dropbox.com/oauth2/authorize'
const DROPBOX_RETURN = `${ORIGIN}/dropbox-auth`

/**
 * Dropbox sign-in in a window of its own (with Dropbox's cookies, so "Continue with Google"
 * works too). When Dropbox sends it back to /dropbox-auth, the main window opens that address:
 * it finishes the sign-in with the code check it saved before leaving.
 */
function openDropboxSignIn(url) {
  if (authWin) {
    authWin.loadURL(url)
    authWin.focus()
    return
  }
  authWin = new BrowserWindow({
    width: 520,
    height: 760,
    parent: win ?? undefined,
    title: 'Sign in to Dropbox',
    webPreferences: { contextIsolation: true, sandbox: true },
  })
  const finish = (e, to) => {
    if (!to.startsWith(DROPBOX_RETURN)) return
    e.preventDefault()
    authWin?.close()
    win?.loadURL(to)
    win?.focus()
  }
  authWin.webContents.on('will-redirect', finish)
  authWin.webContents.on('will-navigate', finish)
  // Google and Apple sign-in open their own small windows
  authWin.webContents.setWindowOpenHandler(() => ({ action: 'allow' }))
  authWin.on('closed', () => (authWin = null))
  authWin.loadURL(url)
}

/**
 * The reader's "Web page" shows an article's own page in a frame. Most sites forbid that
 * (X-Frame-Options, CSP frame-ancestors), so drop those two rules for frames inside Feeder.
 * Pages opened on their own (Dropbox sign-in, the browser) keep every header.
 */
function allowPagesInFrames() {
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    if (details.resourceType !== 'subFrame' || !details.responseHeaders) return callback({})
    const headers = {}
    for (const [name, value] of Object.entries(details.responseHeaders)) {
      const key = name.toLowerCase()
      if (key === 'x-frame-options') continue
      if (key === 'content-security-policy') {
        const kept = value
          .map((policy) =>
            policy
              .split(';')
              .filter((d) => !/^\s*frame-ancestors\b/i.test(d))
              .join(';'),
          )
          .filter((policy) => policy.trim())
        if (kept.length) headers[name] = kept
        continue
      }
      headers[name] = value
    }
    callback({ responseHeaders: headers })
  })
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 720,
    minHeight: 500,
    title: 'Feeder',
    backgroundColor: '#111311',
    webPreferences: { contextIsolation: true, sandbox: true },
  })
  win.loadURL(ORIGIN)
  // Article links and "Open on YouTube" open in the default browser; "Open in IINA"
  // (iina://) goes straight to IINA, with no prompt
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|iina):/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGIN)) {
      e.preventDefault()
      // Dropbox sign-in happens in a window of this app, so it comes back here, not to a browser
      if (url.startsWith(DROPBOX_AUTHORIZE)) openDropboxSignIn(url)
      else shell.openExternal(url)
    }
  })
  win.on('closed', () => (win = null))
}

app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

app.whenReady().then(async () => {
  const { startServer, stopMcp, stopZimit } = require('./dist/server.cjs')
  // Settings > Version: newer Mac builds from GitHub Releases, installed in the background
  const updater = require('./updater.cjs').createUpdater()
  const root = path.join(__dirname, 'web')
  // The MCP server (Settings › AI agents) ships in Resources/mcp; in development it's web/mcp
  const mcpDir = app.isPackaged ? path.join(process.resourcesPath, 'mcp') : path.join(__dirname, '..', 'mcp')
  app.on('before-quit', () => {
    stopMcp()
    stopZimit()
  })
  try {
    await startServer(root, PORT, { mcpDir, nodeBin: process.execPath, updater })
  } catch (e) {
    const { dialog } = require('electron')
    dialog.showErrorBox('Feeder could not start', `Port ${PORT} is in use (${e && e.message}). Quit the other copy of Feeder and try again.`)
    app.quit()
    return
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
      },
      { role: 'windowMenu' },
    ]),
  )
  allowPagesInFrames()
  createWindow()
  updater.start()
  app.on('activate', () => {
    if (!win) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

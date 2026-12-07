// ============================================================
// VaultDesk – Electron Main Entry Point
// ============================================================

import { app, BrowserWindow, shell, ipcMain, nativeTheme, Menu, nativeImage } from 'electron'
import { join } from 'path'
import fs from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { initDatabase } from './database'
import { registerIpcHandlers } from './ipc'
import { getSettings } from './settingsService'
import { lockVault, getVaultStatus } from './vaultService'

let mainWindow: BrowserWindow | null = null
let inactivityTimer: NodeJS.Timeout | null = null

// Isolate repository/development userData (settings.json + vaultdesk.db) inside
// <projectRoot>/vault_data (gitignored) so each fresh git clone starts uninitialized
// instead of inheriting global AppData (%APPDATA%\vaultdesk) from older clones.
if (!app.isPackaged) {
  const projectRoot = join(__dirname, '../..')
  const devDataDir = join(projectRoot, 'vault_data')
  fs.mkdirSync(devDataDir, { recursive: true })
  app.setPath('userData', devDataDir)
}

// ----------------------------------------------------------------
// Window creation
// ----------------------------------------------------------------

function resolveAssetPath(filename: string): string | null {
  const candidates = [
    join(process.resourcesPath || '', filename),
    join(__dirname, '../../resources', filename),
    join(app.getAppPath(), 'resources', filename)
  ]
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p
  }
  return null
}

function createWindow(): void {
  const settings = getSettings()

  // Apply theme before window opens
  if (settings.theme === 'dark')   nativeTheme.themeSource = 'dark'
  else if (settings.theme === 'light') nativeTheme.themeSource = 'light'
  else nativeTheme.themeSource = 'system'

  const pngPath = resolveAssetPath('icon.png')
  const icoPath = resolveAssetPath('icon.ico')

  // Loading 256x256 PNG via nativeImage ensures Windows creates both ICON_SMALL (titlebar)
  // and ICON_BIG (taskbar / Alt+Tab) crisp 32-bit HICON handles.
  let windowIcon = pngPath ? nativeImage.createFromPath(pngPath) : nativeImage.createEmpty()
  if (windowIcon.isEmpty() && icoPath) {
    windowIcon = nativeImage.createFromPath(icoPath)
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: false,
    frame: true,
    titleBarStyle: 'default',
    autoHideMenuBar: true,
    backgroundColor: settings.theme === 'light' ? '#ffffff' : '#0b0e11',
    icon: windowIcon.isEmpty() ? undefined : windowIcon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false
    }
  })

  // Remove default application menu (File, Edit, View, Window, Help)
  mainWindow.removeMenu()

  if (!windowIcon.isEmpty()) {
    mainWindow.setIcon(windowIcon)
  }

  // Native right-click Cut / Copy / Paste / Select All context menu for inputs & text
  mainWindow.webContents.on('context-menu', (_event, params) => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    const template: Electron.MenuItemConstructorOptions[] = []

    if (params.isEditable) {
      template.push(
        { role: 'undo', enabled: params.editFlags.canUndo },
        { role: 'redo', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll }
      )
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      template.push({ role: 'copy' })
    }

    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup({ window: mainWindow })
    }
  })

  // Content Security Policy
  const scriptSrc = is.dev ? "'self' 'unsafe-inline'" : "'self'"
  const connectSrc = is.dev ? "'self' ws://localhost:* http://localhost:*" : "'self'"

  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; " +
          `script-src ${scriptSrc}; ` +
          "style-src 'self' 'unsafe-inline'; " +
          "img-src 'self' data:; " +
          "font-src 'self' data:; " +
          `connect-src ${connectSrc}; ` +
          "object-src 'none'; " +
          "base-uri 'none'"
        ]
      }
    })
  })

  mainWindow.webContents.on('did-fail-load', (e, code, desc, url) => {
    console.error('[MainWindow] did-fail-load:', code, desc, url)
  })
  mainWindow.webContents.on('console-message', (e, level, message, line, sourceId) => {
    console.log(`[Renderer] [${level}] ${message} (${sourceId}:${line})`)
  })

  // Restrict navigation to app content only
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://') && !url.startsWith('http://localhost')) {
      e.preventDefault()
    }
  })

  // Open external links in the OS browser, not in the app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.on('ready-to-show', () => {
    if (mainWindow && !windowIcon.isEmpty()) {
      mainWindow.setIcon(windowIcon)
    }
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    lockVault()
    mainWindow = null
  })

  // Load app
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // Start inactivity timer
  resetInactivityTimer()
}

// ----------------------------------------------------------------
// Auto-lock on inactivity
// ----------------------------------------------------------------

function resetInactivityTimer(): void {
  if (inactivityTimer) clearTimeout(inactivityTimer)
  const settings = getSettings()
  const minutes = settings.autoLockMinutes
  if (!minutes || minutes <= 0) return

  inactivityTimer = setTimeout(() => {
    if (getVaultStatus() === 'unlocked') {
      lockVault()
      mainWindow?.webContents.send('vault:locked')
    }
  }, minutes * 60 * 1000)
}

// Reset timer on user activity signals from renderer
ipcMain.on('activity:reset', () => resetInactivityTimer())

// ----------------------------------------------------------------
// App lifecycle
// ----------------------------------------------------------------

app.whenReady().then(async () => {
  // Portable builds unpack to a transient TEMP folder; avoid binding them to a Start Menu
  // AppUserModelId so Windows Taskbar reads the window/exe icon directly. Installed and dev
  // builds use fresh AppUserModelIds separate from the previously cached com.vaultdesk.app.
  if (!app.isPackaged) {
    electronApp.setAppUserModelId('com.vaultdesk.dev')
  } else if (!process.env['PORTABLE_EXECUTABLE_FILE']) {
    electronApp.setAppUserModelId('com.vaultdesk.desktop')
  }

  optimizer.watchWindowShortcuts

  // Initialize database with optional custom path (async for sql.js WASM load)
  const settings = getSettings()
  await initDatabase(settings.vaultPath || undefined)

  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  lockVault()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  lockVault()
})

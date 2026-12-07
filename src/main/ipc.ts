// ============================================================
// VaultDesk – IPC Handlers
// ============================================================
// All sensitive operations are handled in the main process.
// Inputs are validated before use.
// No sensitive data is ever returned in error messages.
// ============================================================

import { ipcMain, clipboard, dialog, app, nativeTheme } from 'electron'
import path from 'path'
import fs from 'fs'
import {
  getVaultStatus, getVaultUnlockInfo, setupVault, unlockVault, lockVault,
  verifyRecoveryAnswers, resetPinWithRecovery, changePin,
  updateRecoverySettings, migrateLegacyVaultToPin, resetVaultData,
  getCredentials, addCredential, updateCredential, deleteCredential, toggleFavorite,
  buildSecurityReport
} from './vaultService'
import {
  getAllCategories, insertCategory, deleteCategoryById,
  backupDatabase, replaceDatabase, getDatabasePath, initDatabase
} from './database'
import { generatePassword, analyzePassword } from '../security/passwordGenerator'
import { getSettings, saveSettings } from './settingsService'
import {
  validateMasterPin, validatePinHint, validateSecurityQuestions,
  validateCredential, validateCategoryName,
  sanitizeString, sanitizeNumber, sanitizeBoolean
} from '../shared/validation'
import type {
  NewCredential, UpdateCredential, GeneratorOptions, AppSettings,
  SetupVaultPayload, SecurityQuestionAnswer
} from '../shared/types'

function sanitizeSetupPayload(raw: unknown): { payload?: SetupVaultPayload; error?: string } {
  const obj = raw as Record<string, unknown> | null
  if (!obj || typeof obj !== 'object') return { error: 'Invalid setup payload.' }

  const pin = sanitizeString(obj.pin, 20)
  const hint = sanitizeString(obj.hint, 150)
  const rawQuestions = Array.isArray(obj.securityQuestions) ? obj.securityQuestions : []
  const securityQuestions: SecurityQuestionAnswer[] = rawQuestions.slice(0, 3).map((item) => {
    const q = item as Record<string, unknown>
    return {
      question: sanitizeString(q?.question, 200),
      answer: sanitizeString(q?.answer, 200)
    }
  })

  const pinVal = validateMasterPin(pin)
  if (!pinVal.valid) return { error: pinVal.errors.join(' ') }

  const hintVal = validatePinHint(hint.trim(), pin)
  if (!hintVal.valid) return { error: hintVal.errors.join(' ') }

  const qVal = validateSecurityQuestions(securityQuestions)
  if (!qVal.valid) return { error: qVal.errors.join(' ') }

  return { payload: { pin, hint: hint.trim(), securityQuestions } }
}

let clipboardClearTimer: NodeJS.Timeout | null = null

function scheduleClipboardClear(copiedText: string): void {
  if (clipboardClearTimer) {
    clearTimeout(clipboardClearTimer)
    clipboardClearTimer = null
  }
  const delaySeconds = getSettings().clipboardClearSeconds
  if (!delaySeconds || delaySeconds <= 0) return

  clipboardClearTimer = setTimeout(() => {
    try {
      if (clipboard.readText() === copiedText) {
        clipboard.clear()
      }
    } catch {
      // Ignore clipboard access issues when workstation is locked/asleep
    }
    clipboardClearTimer = null
  }, delaySeconds * 1000)
}

export function registerIpcHandlers(): void {

  // ----------------------------------------------------------------
  // Vault lifecycle
  // ----------------------------------------------------------------

  ipcMain.handle('vault:getStatus', async () => {
    return getVaultStatus()
  })

  ipcMain.handle('vault:getUnlockInfo', async () => {
    return getVaultUnlockInfo()
  })

  ipcMain.handle('vault:setup', async (_e, rawPayload: unknown) => {
    const { payload, error } = sanitizeSetupPayload(rawPayload)
    if (!payload) return { success: false, error }
    try {
      await setupVault(payload)
      return { success: true }
    } catch (err) {
      return { success: false, error: (err as Error).message || 'Failed to set up vault.' }
    }
  })

  ipcMain.handle('vault:unlock', async (_e, secret: unknown) => {
    const mp = sanitizeString(secret, 1000)
    if (!mp) return { success: false, error: 'PIN or password is required.' }
    try {
      return await unlockVault(mp)
    } catch {
      return { success: false, error: 'Failed to unlock vault.' }
    }
  })

  ipcMain.handle('vault:lock', async () => {
    lockVault()
  })

  ipcMain.handle('vault:verifyRecoveryAnswers', async (_e, rawAnswers: unknown) => {
    const answers = Array.isArray(rawAnswers)
      ? rawAnswers.slice(0, 3).map(a => sanitizeString(a, 200))
      : []
    if (answers.length === 0) return { success: false, error: 'Please answer your security questions.' }
    try {
      const ok = await verifyRecoveryAnswers(answers)
      return { success: ok, error: ok ? undefined : 'Security answers are incorrect.' }
    } catch {
      return { success: false, error: 'Recovery verification failed.' }
    }
  })

  ipcMain.handle('vault:resetPinWithRecovery', async (_e, rawAnswers: unknown, rawNewPin: unknown) => {
    const answers = Array.isArray(rawAnswers)
      ? rawAnswers.slice(0, 3).map(a => sanitizeString(a, 200))
      : []
    const newPin = sanitizeString(rawNewPin, 20)
    const pinVal = validateMasterPin(newPin)
    if (!pinVal.valid) return { success: false, error: pinVal.errors.join(' ') }
    try {
      return await resetPinWithRecovery(answers, newPin)
    } catch {
      return { success: false, error: 'Failed to reset PIN.' }
    }
  })

  ipcMain.handle('vault:changePin', async (_e, rawCurrentPin: unknown, rawNewPin: unknown) => {
    const currentPin = sanitizeString(rawCurrentPin, 1000)
    const newPin = sanitizeString(rawNewPin, 20)
    if (!currentPin) return { success: false, error: 'Current PIN is required.' }
    const pinVal = validateMasterPin(newPin)
    if (!pinVal.valid) return { success: false, error: pinVal.errors.join(' ') }
    try {
      return await changePin(currentPin, newPin)
    } catch {
      return { success: false, error: 'Failed to change PIN.' }
    }
  })

  ipcMain.handle(
    'vault:updateRecoverySettings',
    async (_e, rawCurrentPin: unknown, rawHint: unknown, rawQuestions: unknown) => {
      const currentPin = sanitizeString(rawCurrentPin, 1000)
      const hint = sanitizeString(rawHint, 150)
      const list = Array.isArray(rawQuestions) ? rawQuestions : []
      const securityQuestions: SecurityQuestionAnswer[] = list.slice(0, 3).map(item => {
        const q = item as Record<string, unknown>
        return {
          question: sanitizeString(q?.question, 200),
          answer: sanitizeString(q?.answer, 200)
        }
      })
      if (!currentPin) return { success: false, error: 'Current PIN is required.' }
      try {
        return await updateRecoverySettings(currentPin, hint, securityQuestions)
      } catch {
        return { success: false, error: 'Failed to update recovery settings.' }
      }
    }
  )

  ipcMain.handle('vault:migrateLegacyToPin', async (_e, rawCurrentPw: unknown, rawPayload: unknown) => {
    const currentPw = sanitizeString(rawCurrentPw, 1000)
    if (!currentPw) return { success: false, error: 'Current password is required.' }
    const { payload, error } = sanitizeSetupPayload(rawPayload)
    if (!payload) return { success: false, error }
    try {
      return await migrateLegacyVaultToPin(currentPw, payload)
    } catch {
      return { success: false, error: 'Failed to migrate vault.' }
    }
  })

  ipcMain.handle('vault:resetVault', async () => {
    try {
      resetVaultData()
      return { success: true }
    } catch {
      return { success: false, error: 'Failed to reset vault.' }
    }
  })

  ipcMain.handle('vault:changeLocation', async (_e, newDirPath: unknown) => {
    try {
      const dirPath = sanitizeString(newDirPath, 1000)
      if (!dirPath || !fs.existsSync(dirPath)) return { success: false, error: 'Invalid directory.' }
      try {
        const currentDbPath = getDatabasePath()
        const newDbPath = path.join(dirPath, 'vaultdesk.db')
        lockVault()
        fs.copyFileSync(currentDbPath, newDbPath)
        await saveSettings({ vaultPath: dirPath })
        await initDatabase(dirPath)
        return { success: true }
      } catch {
        return { success: false, error: 'Failed to move vault.' }
      }
    } catch {
      return { success: false, error: 'Invalid request.' }
    }
  })

  // ----------------------------------------------------------------
  // Credentials
  // ----------------------------------------------------------------

  ipcMain.handle('credentials:getAll', async () => {
    try {
      return getCredentials()
    } catch {
      return []
    }
  })

  ipcMain.handle('credentials:add', async (_e, cred: unknown) => {
    try {
      const c = cred as Record<string, unknown>
      const validation = validateCredential(c)
      if (!validation.valid) return { success: false, error: validation.errors.join(' ') }

      const newCred: NewCredential = {
        platformName: sanitizeString(c.platformName, 200),
        websiteUrl:   sanitizeString(c.websiteUrl, 2000),
        email:        sanitizeString(c.email, 500),
        username:     sanitizeString(c.username, 200),
        password:     sanitizeString(c.password, 10_000),
        category:     sanitizeString(c.category, 100),
        tags:         Array.isArray(c.tags) ? (c.tags as unknown[]).map(t => sanitizeString(t, 50)).slice(0, 20) : [],
        notes:        sanitizeString(c.notes, 10_000),
        isFavorite:   sanitizeBoolean(c.isFavorite)
      }
      const id = addCredential(newCred)
      return { success: true, id }
    } catch (err) {
      return { success: false, error: 'Failed to add credential.' }
    }
  })

  ipcMain.handle('credentials:update', async (_e, cred: unknown) => {
    try {
      const c = cred as Record<string, unknown>
      const id = sanitizeNumber(c.id, 1, Number.MAX_SAFE_INTEGER)
      const update: UpdateCredential = { id }
      if (c.platformName !== undefined) update.platformName = sanitizeString(c.platformName, 200)
      if (c.websiteUrl   !== undefined) update.websiteUrl   = sanitizeString(c.websiteUrl, 2000)
      if (c.email        !== undefined) update.email        = sanitizeString(c.email, 500)
      if (c.username     !== undefined) update.username     = sanitizeString(c.username, 200)
      if (c.password     !== undefined) update.password     = sanitizeString(c.password, 10_000)
      if (c.category     !== undefined) update.category     = sanitizeString(c.category, 100)
      if (c.tags         !== undefined) update.tags         = Array.isArray(c.tags) ? (c.tags as unknown[]).map(t => sanitizeString(t, 50)).slice(0, 20) : []
      if (c.notes        !== undefined) update.notes        = sanitizeString(c.notes, 10_000)
      if (c.isFavorite   !== undefined) update.isFavorite   = sanitizeBoolean(c.isFavorite)
      updateCredential(update)
      return { success: true }
    } catch {
      return { success: false, error: 'Failed to update credential.' }
    }
  })

  ipcMain.handle('credentials:delete', async (_e, id: unknown) => {
    try {
      const credId = sanitizeNumber(id, 1, Number.MAX_SAFE_INTEGER)
      deleteCredential(credId)
      return { success: true }
    } catch {
      return { success: false, error: 'Failed to delete credential.' }
    }
  })

  ipcMain.handle('credentials:toggleFavorite', async (_e, id: unknown, value: unknown) => {
    try {
      toggleFavorite(sanitizeNumber(id, 1, Number.MAX_SAFE_INTEGER), sanitizeBoolean(value))
      return { success: true }
    } catch {
      return { success: false, error: 'Failed to update favorite.' }
    }
  })

  // ----------------------------------------------------------------
  // Categories
  // ----------------------------------------------------------------

  ipcMain.handle('categories:getAll', async () => {
    return getAllCategories()
  })

  ipcMain.handle('categories:add', async (_e, name: unknown) => {
    try {
      const n = sanitizeString(name, 100)
      const v = validateCategoryName(n)
      if (!v.valid) return { success: false, error: v.errors.join(' ') }
      const id = insertCategory(n.trim())
      return { success: true, id }
    } catch {
      return { success: false, error: 'Failed to add category (may already exist).' }
    }
  })

  ipcMain.handle('categories:delete', async (_e, id: unknown) => {
    try {
      deleteCategoryById(sanitizeNumber(id, 1, Number.MAX_SAFE_INTEGER))
      return { success: true }
    } catch {
      return { success: false, error: 'Failed to delete category.' }
    }
  })

  // ----------------------------------------------------------------
  // Security report
  // ----------------------------------------------------------------

  ipcMain.handle('security:getReport', async () => {
    try {
      return buildSecurityReport()
    } catch {
      return null
    }
  })

  // ----------------------------------------------------------------
  // Password generator & analyzer
  // ----------------------------------------------------------------

  ipcMain.handle('password:generate', async (_e, options: unknown) => {
    try {
      const opts = options as GeneratorOptions
      return { success: true, password: generatePassword(opts) }
    } catch (err) {
      return { success: false, error: (err as Error).message }
    }
  })

  ipcMain.handle('password:analyze', async (_e, password: unknown) => {
    const pw = sanitizeString(password, 10_000)
    return analyzePassword(pw)
  })

  // ----------------------------------------------------------------
  // Backup / Restore
  // ----------------------------------------------------------------

  ipcMain.handle('backup:export', async (_e, destPath: unknown) => {
    try {
      const dest = sanitizeString(destPath, 2000)
      if (!dest) return { success: false, error: 'Invalid destination path.' }
      backupDatabase(dest)
      return { success: true }
    } catch {
      return { success: false, error: 'Backup failed.' }
    }
  })

  ipcMain.handle('backup:import', async (_e, srcPath: unknown, masterPassword: unknown) => {
    const src = sanitizeString(srcPath, 2000)
    const mp  = sanitizeString(masterPassword, 1000)
    if (!src || !mp) return { success: false, error: 'Invalid parameters.' }
    try {
      replaceDatabase(src)
      const result = await unlockVault(mp)
      return { success: result.success, error: result.success ? undefined : (result.error ?? 'Wrong PIN or master password for the imported vault.') }
    } catch {
      return { success: false, error: 'Restore failed.' }
    }
  })

  // ----------------------------------------------------------------
  // Settings
  // ----------------------------------------------------------------

  ipcMain.handle('settings:get', async () => {
    return getSettings()
  })

  ipcMain.handle('settings:save', async (_e, settings: unknown) => {
    const s = settings as Partial<AppSettings>
    await saveSettings(s)
    if (s.theme) {
      if (s.theme === 'dark') nativeTheme.themeSource = 'dark'
      else if (s.theme === 'light') nativeTheme.themeSource = 'light'
      else nativeTheme.themeSource = 'system'
    }
  })

  // ----------------------------------------------------------------
  // Dialogs
  // ----------------------------------------------------------------

  ipcMain.handle('dialog:save', async (_e, options: unknown) => {
    const result = await dialog.showSaveDialog(options as Electron.SaveDialogOptions)
    return result.canceled ? undefined : result.filePath
  })

  ipcMain.handle('dialog:open', async (_e, options: unknown) => {
    const result = await dialog.showOpenDialog(options as Electron.OpenDialogOptions)
    return result.canceled ? undefined : result.filePaths
  })

  ipcMain.handle('dialog:directory', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return result.canceled ? undefined : result.filePaths[0]
  })

  // ----------------------------------------------------------------
  // Clipboard
  // ----------------------------------------------------------------

  ipcMain.handle('clipboard:write', async (_e, text: unknown) => {
    const t = sanitizeString(text, 100_000)
    if (!t) return
    clipboard.writeText(t)
    scheduleClipboardClear(t)
  })
}

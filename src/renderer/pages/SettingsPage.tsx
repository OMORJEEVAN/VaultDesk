import React, { useEffect, useState } from 'react'
import {
  Settings, Moon, Sun, Shield, Download, Upload, FolderOpen,
  Lock, Trash2, AlertTriangle, KeyRound, HelpCircle, X, AlertCircle, CheckCircle
} from 'lucide-react'
import { PRESET_SECURITY_QUESTIONS, getPinStrengthWarning } from '@shared/validation'
import type { AppSettings, SecurityQuestionAnswer } from '@shared/types'
import ConfirmDialog from '../components/ConfirmDialog'
import PinPad from '../components/PinPad'
import SecurityQuestionsForm from '../components/SecurityQuestionsForm'

interface Props {
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onLock: () => void
  onReset: () => void
}

export default function SettingsPage({ theme, onToggleTheme, onLock, onReset }: Props) {
  const [settings, setSettings]       = useState<AppSettings | null>(null)
  const [saved, setSaved]             = useState(false)
  const [deleteVault, setDeleteVault] = useState(false)

  // Change PIN modal state
  const [showChangePin, setShowChangePin]   = useState(false)
  const [cpStep, setCpStep]                 = useState<'current' | 'new' | 'confirm'>('current')
  const [cpCurrent, setCpCurrent]           = useState('')
  const [cpNew, setCpNew]                   = useState('')
  const [cpConfirm, setCpConfirm]           = useState('')
  const [cpShowDigits, setCpShowDigits]     = useState(false)
  const [cpShake, setCpShake]               = useState(0)
  const [cpError, setCpError]               = useState('')
  const [cpLoading, setCpLoading]           = useState(false)
  const [cpWeakWarn, setCpWeakWarn]         = useState<string | null>(null)

  // Recovery settings modal state
  const [showRecoveryModal, setShowRecoveryModal] = useState(false)
  const [recCurrentPin, setRecCurrentPin]         = useState('')
  const [recHint, setRecHint]                     = useState('')
  const [recQuestions, setRecQuestions]           = useState<SecurityQuestionAnswer[]>([
    { question: PRESET_SECURITY_QUESTIONS[0], answer: '' },
    { question: PRESET_SECURITY_QUESTIONS[1], answer: '' }
  ])
  const [recError, setRecError]                   = useState('')
  const [recLoading, setRecLoading]               = useState(false)

  // Backup import modal state (replaces unsupported window.prompt in Electron)
  const [importPath, setImportPath]         = useState<string | null>(null)
  const [importSecret, setImportSecret]     = useState('')
  const [importError, setImportError]       = useState('')
  const [importLoading, setImportLoading]   = useState(false)

  // Status banner
  const [toastMsg, setToastMsg]             = useState<{ text: string; ok: boolean } | null>(null)

  const notify = (text: string, ok = true) => {
    setToastMsg({ text, ok })
    setTimeout(() => setToastMsg(null), 4000)
  }

  useEffect(() => {
    window.vaultAPI.getSettings().then(setSettings)
  }, [])

  const save = async (patch: Partial<AppSettings>) => {
    if (!settings) return
    const updated = { ...settings, ...patch }
    setSettings(updated)
    await window.vaultAPI.saveSettings(patch)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const handleExportBackup = async () => {
    const filePath = await window.vaultAPI.showSaveDialog({
      title: 'Export Encrypted Backup',
      defaultPath: `vaultdesk-backup-${Date.now()}.db`,
      filters: [{ name: 'VaultDesk Backup', extensions: ['db'] }]
    })
    if (!filePath) return
    const r = await window.vaultAPI.exportBackup(filePath)
    notify(r.success ? 'Encrypted backup exported successfully.' : `Backup failed: ${r.error}`, r.success)
  }

  const handleImportBackup = async () => {
    const paths = await window.vaultAPI.showOpenDialog({
      title: 'Import Encrypted Backup',
      filters: [{ name: 'VaultDesk Backup', extensions: ['db'] }],
      properties: ['openFile']
    })
    if (!paths?.[0]) return
    setImportPath(paths[0])
    setImportSecret('')
    setImportError('')
  }

  const submitImportBackup = async () => {
    if (!importPath) return
    if (!importSecret) {
      setImportError('Enter the 4-digit PIN (or password) for this backup.')
      return
    }
    setImportError('')
    setImportLoading(true)
    const r = await window.vaultAPI.importBackup(importPath, importSecret)
    setImportLoading(false)
    if (r.success) {
      setImportPath(null)
      notify('Backup restored and unlocked cleanly!', true)
    } else {
      setImportError(r.error ?? 'Failed to open backup with that PIN/password.')
    }
  }

  const handleChangeLocation = async () => {
    const dir = await window.vaultAPI.showDirectoryDialog()
    if (!dir) return
    const r = await window.vaultAPI.changeVaultLocation(dir)
    if (r.success) {
      setSettings(s => s ? { ...s, vaultPath: dir } : s)
      onLock()
    } else {
      notify(`Failed to move vault: ${r.error}`, false)
    }
  }

  const openChangePinModal = () => {
    setCpStep('current')
    setCpCurrent('')
    setCpNew('')
    setCpConfirm('')
    setCpError('')
    setCpWeakWarn(null)
    setShowChangePin(true)
  }

  const handleCpComplete = async (entered: string) => {
    setCpError('')
    if (cpStep === 'current') {
      setCpCurrent(entered)
      setCpNew('')
      setCpStep('new')
      return
    }
    if (cpStep === 'new') {
      const warn = getPinStrengthWarning(entered)
      if (warn) {
        setCpWeakWarn(warn)
        return
      }
      setCpWeakWarn(null)
      setCpConfirm('')
      setCpStep('confirm')
      return
    }
    if (entered !== cpNew) {
      setCpShake(k => k + 1)
      setCpConfirm('')
      setCpError('New PINs do not match.')
      return
    }
    setCpLoading(true)
    const r = await window.vaultAPI.changePin(cpCurrent, cpNew)
    setCpLoading(false)
    if (r.success) {
      setShowChangePin(false)
      notify('4-digit PIN updated successfully.', true)
    } else {
      setCpStep('current')
      setCpCurrent('')
      setCpNew('')
      setCpConfirm('')
      setCpShake(k => k + 1)
      setCpError(r.error ?? 'Could not change PIN.')
    }
  }

  const openRecoveryModal = async () => {
    const unlockInfo = await window.vaultAPI.getVaultUnlockInfo()
    setRecCurrentPin('')
    setRecHint(unlockInfo.pinHint || '')
    if (unlockInfo.securityQuestions.length >= 2) {
      setRecQuestions(
        unlockInfo.securityQuestions.map(q => ({ question: q, answer: '' }))
      )
    } else {
      setRecQuestions([
        { question: PRESET_SECURITY_QUESTIONS[0], answer: '' },
        { question: PRESET_SECURITY_QUESTIONS[1], answer: '' }
      ])
    }
    setRecError('')
    setShowRecoveryModal(true)
  }

  const handleSaveRecovery = async () => {
    setRecError('')
    if (!recCurrentPin) {
      setRecError('Please enter your current 4-digit PIN to authorize recovery changes.')
      return
    }
    setRecLoading(true)
    const r = await window.vaultAPI.updateRecoverySettings(
      recCurrentPin,
      recHint.trim(),
      recQuestions.map(q => ({ question: q.question.trim(), answer: q.answer.trim() }))
    )
    setRecLoading(false)
    if (r.success) {
      setShowRecoveryModal(false)
      notify('PIN hint & security questions updated.', true)
    } else {
      setRecError(r.error ?? 'Failed to update recovery settings.')
    }
  }

  const handleConfirmDeleteVault = async () => {
    const r = await window.vaultAPI.resetVault()
    setDeleteVault(false)
    if (r.success) {
      onReset()
    } else {
      notify(r.error ?? 'Failed to delete vault.', false)
    }
  }

  if (!settings) return null

  return (
    <div className="space-y-6 w-full">
      <div className="flex items-center gap-3">
        <Settings className="w-5 h-5 text-[#d9a206] dark:text-[#fcd535]" />
        <h1 className="text-2xl font-bold text-[#181a20] dark:text-white">Settings</h1>
        {saved && <span className="text-xs text-[#0ecb81] ml-auto animate-fade-in font-medium">✓ Saved</span>}
      </div>

      {toastMsg && (
        <div
          className={`flex items-center gap-2 p-3 rounded-lg text-xs font-medium animate-fade-in border ${
            toastMsg.ok
              ? 'bg-[#0ecb81]/10 border-[#0ecb81]/30 text-[#0ecb81]'
              : 'bg-[#f6465d]/10 border-[#f6465d]/30 text-[#f6465d]'
          }`}
        >
          {toastMsg.ok ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          {toastMsg.text}
        </div>
      )}

      {/* Appearance */}
      <div className="card p-5 space-y-4">
        <h2 className="font-semibold text-[#181a20] dark:text-white text-sm">Appearance</h2>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-[#181a20] dark:text-white">Theme</p>
            <p className="text-xs text-[#707a8a]">Switch between dark and light mode</p>
          </div>
          <button
            className="btn-ghost flex items-center gap-2 px-3 py-1.5 text-sm"
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? <Moon className="w-4 h-4 text-[#d9a206] dark:text-[#fcd535]" /> : <Sun className="w-4 h-4 text-[#d9a206] dark:text-[#fcd535]" />}
            {theme === 'dark' ? 'Dark' : 'Light'}
          </button>
        </div>
      </div>

      {/* PIN & Recovery */}
      <div className="card p-5 space-y-4">
        <h2 className="font-semibold text-[#181a20] dark:text-white text-sm flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#d9a206] dark:text-[#fcd535]" />
          PIN & Account Recovery
        </h2>
        <div className="flex flex-wrap gap-3">
          <button className="btn-ghost text-sm flex items-center gap-2 flex-1 min-w-44 justify-center" onClick={openChangePinModal}>
            <KeyRound className="w-4 h-4 text-[#d9a206] dark:text-[#fcd535]" /> Change 4-Digit PIN
          </button>
          <button className="btn-ghost text-sm flex items-center gap-2 flex-1 min-w-44 justify-center" onClick={openRecoveryModal}>
            <HelpCircle className="w-4 h-4 text-[#d9a206] dark:text-[#fcd535]" /> Hint & Security Questions
          </button>
        </div>
      </div>

      {/* Security */}
      <div className="card p-5 space-y-4">
        <h2 className="font-semibold text-[#181a20] dark:text-white text-sm">Security</h2>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-[#181a20] dark:text-white">Auto-lock after inactivity</p>
            <p className="text-xs text-[#707a8a]">Lock the vault after this many minutes of inactivity (0 = disabled)</p>
          </div>
          <select
            className="input w-32 h-9 text-sm"
            value={settings.autoLockMinutes}
            onChange={e => save({ autoLockMinutes: Number(e.target.value) })}
          >
            <option value={0}>Disabled</option>
            <option value={1}>1 minute</option>
            <option value={5}>5 minutes</option>
            <option value={10}>10 minutes</option>
            <option value={15}>15 minutes</option>
            <option value={30}>30 minutes</option>
            <option value={60}>1 hour</option>
          </select>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-[#181a20] dark:text-white">Clipboard clear delay</p>
            <p className="text-xs text-[#707a8a]">Clear copied password from clipboard after this many seconds</p>
          </div>
          <select
            className="input w-32 h-9 text-sm"
            value={settings.clipboardClearSeconds}
            onChange={e => save({ clipboardClearSeconds: Number(e.target.value) })}
          >
            <option value={0}>Disabled</option>
            <option value={15}>15 seconds</option>
            <option value={30}>30 seconds</option>
            <option value={60}>1 minute</option>
          </select>
        </div>
        <button className="btn-ghost text-sm flex items-center gap-2" onClick={onLock}>
          <Lock className="w-4 h-4 text-[#f6465d]" /> Lock Vault Now
        </button>
      </div>

      {/* Backup & Restore */}
      <div className="card p-5 space-y-3">
        <h2 className="font-semibold text-[#181a20] dark:text-white text-sm">Backup & Restore</h2>
        <p className="text-xs text-[#707a8a]">Backups are always encrypted. The vault file can only be opened with the correct PIN or master password.</p>
        <div className="flex gap-3">
          <button className="btn-ghost text-sm flex items-center gap-2 flex-1 justify-center" onClick={handleExportBackup}>
            <Download className="w-4 h-4" /> Export Backup
          </button>
          <button className="btn-ghost text-sm flex items-center gap-2 flex-1 justify-center" onClick={handleImportBackup}>
            <Upload className="w-4 h-4" /> Import Backup
          </button>
        </div>
      </div>

      {/* Vault location */}
      <div className="card p-5 space-y-3">
        <h2 className="font-semibold text-[#181a20] dark:text-white text-sm">Vault Storage Location</h2>
        <p className="text-xs text-[#181a20] dark:text-white font-mono bg-[#f5f5f5] dark:bg-[#0b0e11] border border-[#eaecef] dark:border-[#2b3139] p-2.5 rounded-lg">
          {settings.vaultPath || '(default: app / project vault_data directory)'}
        </p>
        <button className="btn-ghost text-sm flex items-center gap-2" onClick={handleChangeLocation}>
          <FolderOpen className="w-4 h-4" /> Change Vault Location
        </button>
      </div>

      {/* Danger zone */}
      <div className="card p-5 space-y-3 border-[#f6465d]/20 bg-[#f6465d]/5">
        <h2 className="font-semibold text-[#f6465d] text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> Danger Zone
        </h2>
        <p className="text-xs text-[#707a8a]">
          Deleting vault data permanently erases all stored credentials and resets VaultDesk to first-time setup.
        </p>
        <button className="btn-danger text-sm flex items-center gap-2" onClick={() => setDeleteVault(true)}>
          <Trash2 className="w-4 h-4" /> Delete All Vault Data
        </button>
      </div>

      <ConfirmDialog
        open={deleteVault}
        title="Delete All Vault Data"
        message="This will permanently erase all your stored passwords and PIN settings, returning VaultDesk to setup. This action CANNOT be undone."
        confirmLabel="Delete Everything"
        onConfirm={handleConfirmDeleteVault}
        onCancel={() => setDeleteVault(false)}
        danger
      />

      {/* Change 4-Digit PIN Modal */}
      {showChangePin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm bg-white dark:bg-[#1e2329] rounded-2xl border border-[#eaecef] dark:border-[#2b3139] shadow-card-dark p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-[#181a20] dark:text-white text-base">
                {cpStep === 'current' ? 'Enter Current PIN' : cpStep === 'new' ? 'Enter New 4-Digit PIN' : 'Confirm New PIN'}
              </h3>
              <button
                type="button"
                className="p-1 rounded-lg hover:bg-[#f5f5f5] dark:hover:bg-[#2b3139] text-[#707a8a]"
                onClick={() => setShowChangePin(false)}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <PinPad
              value={cpStep === 'current' ? cpCurrent : cpStep === 'new' ? cpNew : cpConfirm}
              onChange={next => {
                setCpError('')
                if (cpStep === 'current') setCpCurrent(next)
                else if (cpStep === 'new') { setCpWeakWarn(null); setCpNew(next) }
                else setCpConfirm(next)
              }}
              onComplete={handleCpComplete}
              disabled={cpLoading}
              error={Boolean(cpError)}
              shakeKey={cpShake}
              showDigits={cpShowDigits}
              onToggleShow={() => setCpShowDigits(s => !s)}
              autoFocusKeyboard={true}
              compact={true}
            />

            {cpWeakWarn && cpStep === 'new' && (
              <div className="p-3 rounded-lg bg-[#fcd535]/10 border border-[#fcd535]/30 space-y-2">
                <p className="text-xs text-[#d9a206] dark:text-[#fcd535]">{cpWeakWarn}</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost flex-1 text-xs py-1.5" onClick={() => { setCpNew(''); setCpWeakWarn(null) }}>
                    Change
                  </button>
                  <button type="button" className="btn-primary flex-1 text-xs py-1.5" onClick={() => { setCpWeakWarn(null); setCpConfirm(''); setCpStep('confirm') }}>
                    Use Anyway
                  </button>
                </div>
              </div>
            )}

            {cpError && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {cpError}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Update Recovery Settings Modal */}
      {showRecoveryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-[#1e2329] rounded-2xl border border-[#eaecef] dark:border-[#2b3139] shadow-card-dark flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#eaecef] dark:border-[#2b3139]">
              <h3 className="font-semibold text-[#181a20] dark:text-white text-base">Update Hint & Security Questions</h3>
              <button
                type="button"
                className="p-1 rounded-lg hover:bg-[#f5f5f5] dark:hover:bg-[#2b3139] text-[#707a8a]"
                onClick={() => setShowRecoveryModal(false)}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#181a20] dark:text-[#eaecef] mb-1">
                  Current 4-Digit PIN (Required to Confirm)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  className="input h-9 text-sm font-mono tracking-widest"
                  placeholder="••••"
                  value={recCurrentPin}
                  onChange={e => { setRecCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4)); setRecError('') }}
                />
              </div>

              <SecurityQuestionsForm
                hint={recHint}
                onHintChange={h => { setRecHint(h); setRecError('') }}
                questions={recQuestions}
                onQuestionsChange={q => { setRecQuestions(q); setRecError('') }}
                disabled={recLoading}
              />

              {recError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {recError}
                </div>
              )}
            </div>

            <div className="flex gap-3 px-6 py-4 border-t border-[#eaecef] dark:border-[#2b3139]">
              <button className="btn-ghost flex-1 text-sm" onClick={() => setShowRecoveryModal(false)} disabled={recLoading}>
                Cancel
              </button>
              <button className="btn-primary flex-1 text-sm font-semibold" onClick={handleSaveRecovery} disabled={recLoading}>
                {recLoading ? 'Saving...' : 'Save Recovery Settings'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Backup PIN Modal */}
      {importPath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm bg-white dark:bg-[#1e2329] rounded-2xl border border-[#eaecef] dark:border-[#2b3139] shadow-card-dark p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-[#181a20] dark:text-white text-base">Decrypt Backup File</h3>
              <button
                type="button"
                className="p-1 rounded-lg hover:bg-[#f5f5f5] dark:hover:bg-[#2b3139] text-[#707a8a]"
                onClick={() => setImportPath(null)}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#707a8a]">
              Enter the 4-digit PIN (or legacy master password) used to protect this backup file.
            </p>
            <input
              type="password"
              className="input h-10 font-mono text-sm"
              placeholder="Backup PIN or password"
              value={importSecret}
              onChange={e => { setImportSecret(e.target.value); setImportError('') }}
              onKeyDown={e => e.key === 'Enter' && submitImportBackup()}
              autoFocus
            />
            {importError && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {importError}
              </div>
            )}
            <div className="flex gap-3">
              <button className="btn-ghost flex-1 text-sm" onClick={() => setImportPath(null)} disabled={importLoading}>
                Cancel
              </button>
              <button className="btn-primary flex-1 text-sm font-semibold" onClick={submitImportBackup} disabled={importLoading}>
                {importLoading ? 'Restoring...' : 'Restore Vault'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

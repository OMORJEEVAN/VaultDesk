import React, { useEffect, useState } from 'react'
import {
  Shield, Eye, EyeOff, AlertCircle, ArrowLeft, HelpCircle,
  Lightbulb, KeyRound, Trash2, CheckCircle, Clock
} from 'lucide-react'
import { PRESET_SECURITY_QUESTIONS, getPinStrengthWarning } from '@shared/validation'
import type { VaultUnlockInfo, SecurityQuestionAnswer } from '@shared/types'
import PinPad from '../components/PinPad'
import SecurityQuestionsForm from '../components/SecurityQuestionsForm'
import appLogo from '../assets/logo.png'

interface Props {
  onUnlocked: () => void
  onReset: () => void
}

type View =
  | 'pin'
  | 'legacy'
  | 'legacy-upgrade'
  | 'forgot'
  | 'forgot-new-pin'
  | 'forgot-confirm-pin'
  | 'confirm-reset-vault'

export default function Unlock({ onUnlocked, onReset }: Props): React.ReactElement {
  const [info, setInfo]                     = useState<VaultUnlockInfo | null>(null)
  const [view, setView]                     = useState<View>('pin')
  const [pin, setPin]                       = useState('')
  const [showDigits, setShowDigits]         = useState(false)
  const [attempts, setAttempts]             = useState(0)
  const [cooldownSeconds, setCooldown]      = useState(0)
  const [loading, setLoading]               = useState(false)
  const [error, setError]                   = useState('')

  // Legacy password flow
  const [legacyPassword, setLegacyPassword] = useState('')
  const [showLegacyPw, setShowLegacyPw]     = useState(false)

  // Forgot PIN recovery flow
  const [answers, setAnswers]               = useState<string[]>([])
  const [newPin, setNewPin]                 = useState('')
  const [confirmNewPin, setConfirmNewPin]   = useState('')
  const [newPinShake, setNewPinShake]       = useState(0)
  const [weakWarning, setWeakWarning]       = useState<string | null>(null)

  // Legacy upgrade recovery questions
  const [upgradeHint, setUpgradeHint]       = useState('')
  const [upgradeQuestions, setUpgradeQuestions] = useState<SecurityQuestionAnswer[]>([
    { question: PRESET_SECURITY_QUESTIONS[0], answer: '' },
    { question: PRESET_SECURITY_QUESTIONS[1], answer: '' }
  ])
  const [upgradeStep, setUpgradeStep]       = useState<'pin' | 'confirm' | 'recovery'>('pin')

  // Reset vault confirmation
  const [resetConfirmText, setResetConfirmText] = useState('')

  useEffect(() => {
    window.vaultAPI.getVaultUnlockInfo().then(data => {
      setInfo(data)
      setView(data.authMode === 'legacy-password' ? 'legacy' : 'pin')
      setAnswers(data.securityQuestions.map(() => ''))
      if (data.lockedUntil) {
        const diff = Math.ceil((Date.parse(data.lockedUntil) - Date.now()) / 1000)
        if (diff > 0) setCooldown(diff)
      }
    })
  }, [])

  // Countdown tick for rate-limit lockouts
  useEffect(() => {
    if (cooldownSeconds <= 0) return
    const timer = setInterval(() => {
      setCooldown(prev => {
        if (prev <= 1) {
          setError('')
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldownSeconds])

  const handlePinComplete = async (entered: string) => {
    if (cooldownSeconds > 0 || loading) return
    setError('')
    setLoading(true)
    const result = await window.vaultAPI.unlockVault(entered)
    setLoading(false)

    if (result.success) {
      onUnlocked()
    } else {
      setAttempts(a => a + 1)
      setPin('')
      setError(result.error ?? 'Incorrect PIN.')
      if (result.retryAfterSeconds && result.retryAfterSeconds > 0) {
        setCooldown(result.retryAfterSeconds)
      }
    }
  }

  const handleLegacyUnlock = async () => {
    if (!legacyPassword) {
      setError('Please enter your master password.')
      return
    }
    setError('')
    setLoading(true)
    const result = await window.vaultAPI.unlockVault(legacyPassword)
    setLoading(false)
    if (result.success) {
      setNewPin('')
      setConfirmNewPin('')
      setUpgradeStep('pin')
      setView('legacy-upgrade')
    } else {
      setAttempts(a => a + 1)
      setError(result.error ?? 'Incorrect master password.')
      if (result.retryAfterSeconds && result.retryAfterSeconds > 0) {
        setCooldown(result.retryAfterSeconds)
      }
    }
  }

  const handleVerifyAnswers = async () => {
    setError('')
    if (answers.some(a => !a.trim())) {
      setError('Please answer all security questions.')
      return
    }
    setLoading(true)
    const result = await window.vaultAPI.verifyRecoveryAnswers(answers)
    setLoading(false)
    if (result.success) {
      setNewPin('')
      setConfirmNewPin('')
      setWeakWarning(null)
      setView('forgot-new-pin')
    } else {
      setError(result.error ?? 'Security answers are incorrect.')
    }
  }

  const handleRecoveryNewPinEntered = (entered: string) => {
    setError('')
    const warn = getPinStrengthWarning(entered)
    if (warn) {
      setWeakWarning(warn)
      return
    }
    setWeakWarning(null)
    setConfirmNewPin('')
    setView('forgot-confirm-pin')
  }

  const handleRecoveryConfirmEntered = async (entered: string) => {
    if (entered !== newPin) {
      setNewPinShake(k => k + 1)
      setConfirmNewPin('')
      setError('PINs do not match. Try again.')
      return
    }
    setError('')
    setLoading(true)
    const result = await window.vaultAPI.resetPinWithRecovery(answers, newPin)
    setLoading(false)
    if (result.success) {
      onUnlocked()
    } else {
      setConfirmNewPin('')
      setError(result.error ?? 'Failed to reset PIN.')
    }
  }

  const handleLegacyUpgradeComplete = async () => {
    setError('')
    setLoading(true)
    const result = await window.vaultAPI.migrateLegacyVaultToPin(legacyPassword, {
      pin: newPin,
      hint: upgradeHint.trim(),
      securityQuestions: upgradeQuestions.map(q => ({
        question: q.question.trim(),
        answer: q.answer.trim()
      }))
    })
    setLoading(false)
    if (result.success) {
      onUnlocked()
    } else {
      setError(result.error ?? 'Migration failed.')
    }
  }

  const handleResetVault = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') {
      setError('Please type RESET to confirm.')
      return
    }
    setError('')
    setLoading(true)
    const result = await window.vaultAPI.resetVault()
    setLoading(false)
    if (result.success) {
      onReset()
    } else {
      setError(result.error ?? 'Failed to reset vault.')
    }
  }

  if (!info) {
    return (
      <div className="flex items-center justify-center h-screen bg-white dark:bg-[#0b0e11]">
        <div className="w-8 h-8 border-2 border-[#fcd535] border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  // ---- View 1: Standard 4-Digit PIN Unlock ----
  if (view === 'pin') {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-white dark:bg-[#0b0e11] text-[#181a20] dark:text-[#eaecef] px-6 animate-fade-in">
        <div className="w-full max-w-sm space-y-5">
          <div className="text-center">
            <img src={appLogo} alt="VaultDesk" className="w-16 h-16 rounded-2xl object-contain shadow-sm border border-[#fcd535]/30 mx-auto mb-3" />
            <h2 className="text-2xl font-bold text-[#181a20] dark:text-white">Unlock VaultDesk</h2>
            <p className="text-[#707a8a] text-sm mt-1">Enter your 4-digit PIN to access your vault</p>
          </div>

          <div className="card p-6 space-y-4">
            <PinPad
              value={pin}
              onChange={next => { setPin(next); if (cooldownSeconds === 0) setError('') }}
              onComplete={handlePinComplete}
              disabled={loading || cooldownSeconds > 0}
              error={Boolean(error)}
              shakeKey={attempts}
              showDigits={showDigits}
              onToggleShow={() => setShowDigits(s => !s)}
              autoFocusKeyboard={true}
            />

            {cooldownSeconds > 0 ? (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs font-medium animate-fade-in">
                <Clock className="w-4 h-4 shrink-0" />
                <span>Too many incorrect attempts. Try again in {cooldownSeconds}s.</span>
              </div>
            ) : error ? (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs animate-fade-in">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : loading ? (
              <div className="flex items-center justify-center gap-2 text-xs text-[#707a8a]">
                <div className="w-3.5 h-3.5 border-2 border-[#fcd535] border-t-transparent rounded-full animate-spin" />
                Verifying PIN...
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-center">
            <button
              type="button"
              className="text-xs font-medium text-[#d9a206] dark:text-[#fcd535] hover:underline flex items-center gap-1.5"
              onClick={() => { setError(''); setPin(''); setView('forgot') }}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Forgot PIN?
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ---- View 2: Forgot PIN (Hint + Security Questions + Reset Vault option) ----
  if (view === 'forgot') {
    return (
      <div className="h-screen overflow-y-auto bg-white dark:bg-[#0b0e11] text-[#181a20] dark:text-[#eaecef] px-6 py-8 flex flex-col items-center animate-fade-in">
        <div className="w-full max-w-md space-y-5 my-auto">
          <div className="flex items-center justify-between">
            <button
              type="button"
              className="text-xs text-[#707a8a] hover:text-[#181a20] dark:hover:text-white flex items-center gap-1.5"
              onClick={() => {
                setError('')
                setView(info.authMode === 'legacy-password' ? 'legacy' : 'pin')
              }}
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Unlock
            </button>
          </div>

          <div className="text-center">
            <div className="w-12 h-12 rounded-xl bg-[#fcd535]/15 border border-[#fcd535]/30 flex items-center justify-center mx-auto mb-3">
              <KeyRound className="w-6 h-6 text-[#d9a206] dark:text-[#fcd535]" />
            </div>
            <h2 className="text-2xl font-bold text-[#181a20] dark:text-white">Forgot Your PIN?</h2>
            <p className="text-[#707a8a] text-sm mt-1">
              Check your PIN hint or answer your security questions to set a new PIN without losing any data.
            </p>
          </div>

          {/* PIN Hint Card */}
          <div className="card p-4 space-y-2 border-[#fcd535]/30 bg-[#fcd535]/5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#d9a206] dark:text-[#fcd535]">
              <Lightbulb className="w-4 h-4" />
              Your PIN Hint
            </div>
            {info.pinHint ? (
              <p className="text-sm text-[#181a20] dark:text-white font-medium pl-6">
                "{info.pinHint}"
              </p>
            ) : (
              <p className="text-xs text-[#707a8a] pl-6">
                No PIN hint was set for this vault.
              </p>
            )}
          </div>

          {/* Security Questions Recovery */}
          {info.hasRecovery && (
            <div className="card p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[#181a20] dark:text-white">
                Recover via Security Questions
              </h3>

              <div className="space-y-3">
                {info.securityQuestions.map((question, idx) => (
                  <div key={idx}>
                    <label className="block text-xs font-medium text-[#707a8a] mb-1">
                      {idx + 1}. {question}
                    </label>
                    <input
                      type="text"
                      className="input h-9 text-sm"
                      placeholder="Your answer"
                      value={answers[idx] ?? ''}
                      onChange={e => {
                        setError('')
                        const next = [...answers]
                        next[idx] = e.target.value
                        setAnswers(next)
                      }}
                      onKeyDown={e => e.key === 'Enter' && handleVerifyAnswers()}
                      disabled={loading}
                      autoComplete="off"
                    />
                  </div>
                ))}
              </div>

              {error && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {error}
                </div>
              )}

              <button
                type="button"
                className="btn-primary w-full py-2.5 text-sm font-semibold"
                onClick={handleVerifyAnswers}
                disabled={loading}
              >
                {loading ? 'Verifying Answers...' : 'Verify Answers & Reset PIN'}
              </button>
            </div>
          )}

          {/* Start Fresh Fallback */}
          <div className="card p-4 border-[#f6465d]/20 bg-[#f6465d]/5 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[#181a20] dark:text-white">Cannot remember PIN or answers?</p>
              <p className="text-[11px] text-[#707a8a]">Resetting deletes all saved credentials permanently.</p>
            </div>
            <button
              type="button"
              className="btn-danger text-xs shrink-0 px-3 py-1.5"
              onClick={() => { setError(''); setResetConfirmText(''); setView('confirm-reset-vault') }}
            >
              Reset Vault
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ---- View 3 & 4: Set & Confirm New 4-Digit PIN after Recovery ----
  if (view === 'forgot-new-pin' || view === 'forgot-confirm-pin') {
    const isConfirm = view === 'forgot-confirm-pin'
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-white dark:bg-[#0b0e11] text-[#181a20] dark:text-[#eaecef] px-6 animate-fade-in">
        <div className="w-full max-w-sm space-y-5">
          <div className="text-center">
            <div className="w-12 h-12 rounded-xl bg-[#0ecb81]/15 border border-[#0ecb81]/30 flex items-center justify-center mx-auto mb-3">
              <CheckCircle className="w-6 h-6 text-[#0ecb81]" />
            </div>
            <h2 className="text-2xl font-bold text-[#181a20] dark:text-white">
              {isConfirm ? 'Confirm New PIN' : 'Set New 4-Digit PIN'}
            </h2>
            <p className="text-[#707a8a] text-sm mt-1">
              {isConfirm
                ? 'Re-enter your new PIN to save and unlock your vault'
                : 'Identity verified! Choose a new 4-digit PIN.'}
            </p>
          </div>

          <div className="card p-6 space-y-4">
            <PinPad
              value={isConfirm ? confirmNewPin : newPin}
              onChange={next => {
                setError('')
                if (isConfirm) setConfirmNewPin(next)
                else {
                  setWeakWarning(null)
                  setNewPin(next)
                }
              }}
              onComplete={isConfirm ? handleRecoveryConfirmEntered : handleRecoveryNewPinEntered}
              disabled={loading}
              error={Boolean(error)}
              shakeKey={newPinShake}
              showDigits={showDigits}
              onToggleShow={() => setShowDigits(s => !s)}
              autoFocusKeyboard={true}
            />

            {weakWarning && !isConfirm && (
              <div className="p-3 rounded-lg bg-[#fcd535]/10 border border-[#fcd535]/30 space-y-2.5">
                <p className="text-xs text-[#d9a206] dark:text-[#fcd535] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{weakWarning}</span>
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-ghost flex-1 text-xs py-1.5"
                    onClick={() => { setNewPin(''); setWeakWarning(null) }}
                  >
                    Change PIN
                  </button>
                  <button
                    type="button"
                    className="btn-primary flex-1 text-xs py-1.5"
                    onClick={() => { setWeakWarning(null); setConfirmNewPin(''); setView('forgot-confirm-pin') }}
                  >
                    Use Anyway
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              className="text-xs text-[#707a8a] hover:text-[#181a20] dark:hover:text-white flex items-center gap-1.5"
              onClick={() => {
                setError('')
                setWeakWarning(null)
                if (isConfirm) {
                  setConfirmNewPin('')
                  setNewPin('')
                  setView('forgot-new-pin')
                } else {
                  setView('forgot')
                }
              }}
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ---- View 5: Confirm Reset Vault (Permanent Erase) ----
  if (view === 'confirm-reset-vault') {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-white dark:bg-[#0b0e11] text-[#181a20] dark:text-[#eaecef] px-6 animate-fade-in">
        <div className="w-full max-w-md space-y-5">
          <div className="text-center">
            <div className="w-12 h-12 rounded-xl bg-[#f6465d]/15 border border-[#f6465d]/30 flex items-center justify-center mx-auto mb-3">
              <Trash2 className="w-6 h-6 text-[#f6465d]" />
            </div>
            <h2 className="text-2xl font-bold text-[#181a20] dark:text-white">Reset Vault Data?</h2>
            <p className="text-[#707a8a] text-sm mt-1">
              This will permanently erase all saved passwords in this vault and let you create a fresh 4-digit PIN.
            </p>
          </div>

          <div className="card p-6 space-y-4 border-[#f6465d]/30">
            <div>
              <label className="block text-xs font-medium text-[#707a8a] mb-1.5">
                Type <span className="font-mono font-bold text-[#f6465d]">RESET</span> to confirm
              </label>
              <input
                type="text"
                className="input font-mono text-sm"
                placeholder="RESET"
                value={resetConfirmText}
                onChange={e => { setResetConfirmText(e.target.value); setError('') }}
                onKeyDown={e => e.key === 'Enter' && handleResetVault()}
                autoFocus
              />
            </div>

            {error && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                className="btn-ghost flex-1 text-sm"
                onClick={() => {
                  setError('')
                  setView(info.authMode === 'legacy-password' ? 'legacy' : 'forgot')
                }}
                disabled={loading}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger flex-1 text-sm font-semibold"
                onClick={handleResetVault}
                disabled={loading || resetConfirmText.trim().toUpperCase() !== 'RESET'}
              >
                {loading ? 'Deleting...' : 'Erase & Start Fresh'}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ---- View 6: Legacy v1 Master Password Unlock ----
  if (view === 'legacy') {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-white dark:bg-[#0b0e11] text-[#181a20] dark:text-[#eaecef] px-6 animate-fade-in">
        <div className="w-full max-w-sm space-y-5">
          <div className="text-center">
            <img src={appLogo} alt="VaultDesk" className="w-16 h-16 rounded-2xl object-contain shadow-sm border border-[#fcd535]/30 mx-auto mb-3" />
            <h2 className="text-2xl font-bold text-[#181a20] dark:text-white">Unlock VaultDesk</h2>
            <p className="text-[#707a8a] text-sm mt-1">
              Legacy password vault detected — unlock to migrate to a 4-digit PIN
            </p>
          </div>

          <div className="card p-6 space-y-4">
            <div>
              <label className="block text-sm font-medium text-[#181a20] dark:text-[#eaecef] mb-1.5">Master Password</label>
              <div className="relative">
                <input
                  type={showLegacyPw ? 'text' : 'password'}
                  className={`input pr-10 font-mono ${error ? 'border-[#f6465d]/50 focus:ring-[#f6465d]/30' : ''}`}
                  placeholder="Enter your previous master password"
                  value={legacyPassword}
                  onChange={e => { setLegacyPassword(e.target.value); setError('') }}
                  onKeyDown={e => e.key === 'Enter' && handleLegacyUnlock()}
                  autoFocus
                  disabled={loading || cooldownSeconds > 0}
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#707a8a] hover:text-[#181a20] dark:hover:text-white"
                  onClick={() => setShowLegacyPw(v => !v)}
                >
                  {showLegacyPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {cooldownSeconds > 0 ? `Too many attempts. Try again in ${cooldownSeconds}s.` : error}
              </div>
            )}

            <button
              className="btn-primary w-full py-3 font-semibold"
              onClick={handleLegacyUnlock}
              disabled={loading || !legacyPassword || cooldownSeconds > 0}
            >
              {loading ? 'Unlocking...' : (
                <span className="flex items-center justify-center gap-2">
                  <Shield className="w-4 h-4" /> Unlock Vault
                </span>
              )}
            </button>
          </div>

          <div className="text-center">
            <button
              type="button"
              className="text-xs text-[#707a8a] hover:text-[#f6465d] transition-colors"
              onClick={() => { setError(''); setResetConfirmText(''); setView('confirm-reset-vault') }}
            >
              Forgot previous password? Reset Vault & Start Fresh
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ---- View 7: Upgrade Legacy Vault to 4-Digit PIN ----
  return (
    <div className="h-screen overflow-y-auto bg-white dark:bg-[#0b0e11] text-[#181a20] dark:text-[#eaecef] px-6 py-8 flex flex-col items-center animate-fade-in">
      <div className="w-full max-w-md space-y-5 my-auto">
        <div className="text-center">
          <img src={appLogo} alt="VaultDesk" className="w-12 h-12 rounded-xl object-contain shadow-sm border border-[#fcd535]/30 mx-auto mb-3" />
          <h2 className="text-2xl font-bold text-[#181a20] dark:text-white">Upgrade to 4-Digit PIN</h2>
          <p className="text-[#707a8a] text-sm mt-1">
            Set a 4-digit PIN and security questions. All existing passwords stay safe.
          </p>
        </div>

        <div className="card p-6 space-y-4">
          {upgradeStep === 'pin' && (
            <>
              <p className="text-xs font-medium text-center text-[#707a8a]">Enter your new 4-digit PIN</p>
              <PinPad
                value={newPin}
                onChange={next => { setNewPin(next); setError('') }}
                onComplete={() => { setConfirmNewPin(''); setUpgradeStep('confirm') }}
                showDigits={showDigits}
                onToggleShow={() => setShowDigits(s => !s)}
                autoFocusKeyboard={true}
              />
            </>
          )}

          {upgradeStep === 'confirm' && (
            <>
              <p className="text-xs font-medium text-center text-[#707a8a]">Confirm your new 4-digit PIN</p>
              <PinPad
                value={confirmNewPin}
                onChange={next => { setConfirmNewPin(next); setError('') }}
                onComplete={entered => {
                  if (entered !== newPin) {
                    setNewPinShake(k => k + 1)
                    setConfirmNewPin('')
                    setError('PINs do not match. Try again.')
                    return
                  }
                  setError('')
                  setUpgradeStep('recovery')
                }}
                error={Boolean(error)}
                shakeKey={newPinShake}
                showDigits={showDigits}
                onToggleShow={() => setShowDigits(s => !s)}
                autoFocusKeyboard={true}
              />
            </>
          )}

          {upgradeStep === 'recovery' && (
            <>
              <SecurityQuestionsForm
                hint={upgradeHint}
                onHintChange={h => { setUpgradeHint(h); setError('') }}
                questions={upgradeQuestions}
                onQuestionsChange={q => { setUpgradeQuestions(q); setError('') }}
                disabled={loading}
              />
              <button
                type="button"
                className="btn-primary w-full py-2.5 text-sm font-semibold"
                onClick={handleLegacyUpgradeComplete}
                disabled={loading}
              >
                {loading ? 'Upgrading Vault...' : 'Save PIN & Enter Vault'}
              </button>
            </>
          )}

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}
        </div>

        <div className="text-center">
          <button
            type="button"
            className="text-xs text-[#707a8a] hover:text-[#181a20] dark:hover:text-white"
            onClick={onUnlocked}
          >
            Skip for now →
          </button>
        </div>
      </div>
    </div>
  )
}

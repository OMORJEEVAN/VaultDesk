import React, { useState } from 'react'
import { AlertCircle, CheckCircle, ArrowLeft, Shield } from 'lucide-react'
import {
  PRESET_SECURITY_QUESTIONS,
  validateMasterPin,
  validatePinHint,
  validateSecurityQuestions,
  getPinStrengthWarning
} from '@shared/validation'
import type { SecurityQuestionAnswer } from '@shared/types'
import PinPad from '../components/PinPad'
import SecurityQuestionsForm from '../components/SecurityQuestionsForm'
import appLogo from '../assets/logo.png'

interface Props { onComplete: () => void }

type Step = 'welcome' | 'create-pin' | 'confirm-pin' | 'recovery'

export default function Setup({ onComplete }: Props): React.ReactElement {
  const [step, setStep]                 = useState<Step>('welcome')
  const [pin, setPin]                   = useState('')
  const [confirm, setConfirm]           = useState('')
  const [showDigits, setShowDigits]     = useState(false)
  const [weakWarning, setWeakWarning]   = useState<string | null>(null)
  const [mismatchKey, setMismatchKey]   = useState(0)
  const [hint, setHint]                 = useState('')
  const [questions, setQuestions]       = useState<SecurityQuestionAnswer[]>([
    { question: PRESET_SECURITY_QUESTIONS[0], answer: '' },
    { question: PRESET_SECURITY_QUESTIONS[1], answer: '' }
  ])
  const [loading, setLoading]           = useState(false)
  const [error, setError]               = useState('')

  const handlePinEntered = (entered: string) => {
    setError('')
    const warning = getPinStrengthWarning(entered)
    if (warning) {
      setWeakWarning(warning)
      return
    }
    setWeakWarning(null)
    setConfirm('')
    setStep('confirm-pin')
  }

  const handleAcceptWeakPin = () => {
    setWeakWarning(null)
    setConfirm('')
    setStep('confirm-pin')
  }

  const handleConfirmEntered = (entered: string) => {
    if (entered !== pin) {
      setMismatchKey(k => k + 1)
      setError('PINs do not match. Please try again.')
      setConfirm('')
      return
    }
    setError('')
    setStep('recovery')
  }

  const handleCreateVault = async () => {
    setError('')
    const pinVal = validateMasterPin(pin)
    if (!pinVal.valid) {
      setError(pinVal.errors[0])
      return
    }
    const hintVal = validatePinHint(hint.trim(), pin)
    if (!hintVal.valid) {
      setError(hintVal.errors[0])
      return
    }
    const qVal = validateSecurityQuestions(questions)
    if (!qVal.valid) {
      setError(qVal.errors[0])
      return
    }

    setLoading(true)
    const result = await window.vaultAPI.setupVault({
      pin,
      hint: hint.trim(),
      securityQuestions: questions.map(q => ({
        question: q.question.trim(),
        answer: q.answer.trim()
      }))
    })
    setLoading(false)

    if (result.success) {
      onComplete()
    } else {
      setError(result.error ?? 'Setup failed.')
    }
  }

  if (step === 'welcome') {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-white dark:bg-[#0b0e11] text-[#181a20] dark:text-[#eaecef] px-6 animate-fade-in">
        <div className="flex flex-col items-center gap-6 max-w-md text-center">
          <img src={appLogo} alt="VaultDesk" className="w-20 h-20 rounded-2xl object-contain shadow-sm border border-[#fcd535]/30" />
          <div>
            <h1 className="text-3xl font-bold text-[#181a20] dark:text-white mb-2">Welcome to VaultDesk</h1>
            <p className="text-[#707a8a] text-base leading-relaxed">
              Your secure, completely offline password vault. All data is encrypted on your device — nothing ever leaves your computer.
            </p>
          </div>
          <div className="w-full bg-[#fafafa] dark:bg-[#1e2329] rounded-xl border border-[#eaecef] dark:border-[#2b3139] p-4 text-left space-y-2.5">
            {[
              'Fast iPhone-style 4-digit PIN lock & cooldown protection',
              '256-bit AES-256-GCM encryption for all stored credentials',
              'Argon2id key wrapping with PIN hint & security question recovery',
              'Fully offline — no cloud, no telemetry, isolated per vault'
            ].map((f, i) => (
              <div key={i} className="flex items-center gap-2.5 text-sm text-[#181a20] dark:text-[#eaecef]">
                <CheckCircle className="w-4 h-4 text-[#d9a206] dark:text-[#fcd535] shrink-0" />
                {f}
              </div>
            ))}
          </div>
          <button className="btn-primary w-full py-3 text-base font-semibold" onClick={() => setStep('create-pin')}>
            Create My Vault
          </button>
        </div>
      </div>
    )
  }

  if (step === 'create-pin' || step === 'confirm-pin') {
    const isConfirm = step === 'confirm-pin'
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-white dark:bg-[#0b0e11] text-[#181a20] dark:text-[#eaecef] px-6 animate-fade-in">
        <div className="w-full max-w-sm space-y-5">
          <div className="text-center">
            <img src={appLogo} alt="VaultDesk" className="w-14 h-14 rounded-xl object-contain shadow-sm border border-[#fcd535]/30 mx-auto mb-3" />
            <p className="text-xs font-mono uppercase tracking-wider text-[#d9a206] dark:text-[#fcd535] mb-1">
              Step {isConfirm ? '2' : '1'} of 3
            </p>
            <h2 className="text-2xl font-bold text-[#181a20] dark:text-white">
              {isConfirm ? 'Confirm Your 4-Digit PIN' : 'Create 4-Digit PIN'}
            </h2>
            <p className="text-[#707a8a] text-sm mt-1">
              {isConfirm ? 'Re-enter your 4-digit PIN to verify' : 'Type on your keyboard or tap the keypad below'}
            </p>
          </div>

          <div className="card p-6 space-y-4">
            <PinPad
              value={isConfirm ? confirm : pin}
              onChange={next => {
                setError('')
                if (isConfirm) setConfirm(next)
                else {
                  setWeakWarning(null)
                  setPin(next)
                }
              }}
              onComplete={isConfirm ? handleConfirmEntered : handlePinEntered}
              error={Boolean(error)}
              shakeKey={mismatchKey}
              showDigits={showDigits}
              onToggleShow={() => setShowDigits(s => !s)}
              autoFocusKeyboard={true}
            />

            {weakWarning && !isConfirm && (
              <div className="p-3 rounded-lg bg-[#fcd535]/10 border border-[#fcd535]/30 space-y-2.5 animate-fade-in">
                <p className="text-xs text-[#d9a206] dark:text-[#fcd535] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{weakWarning}</span>
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-ghost flex-1 text-xs py-1.5"
                    onClick={() => { setPin(''); setWeakWarning(null) }}
                  >
                    Change PIN
                  </button>
                  <button
                    type="button"
                    className="btn-primary flex-1 text-xs py-1.5"
                    onClick={handleAcceptWeakPin}
                  >
                    Use Anyway
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs animate-fade-in">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              className="text-xs text-[#707a8a] hover:text-[#181a20] dark:hover:text-white flex items-center gap-1.5 transition-colors"
              onClick={() => {
                setError('')
                setWeakWarning(null)
                if (isConfirm) {
                  setConfirm('')
                  setPin('')
                  setStep('create-pin')
                } else {
                  setPin('')
                  setStep('welcome')
                }
              }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {isConfirm ? 'Change PIN' : 'Back'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="h-screen overflow-y-auto bg-white dark:bg-[#0b0e11] text-[#181a20] dark:text-[#eaecef] px-6 py-8 animate-fade-in flex flex-col items-center">
      <div className="w-full max-w-md space-y-5 my-auto">
        <div className="text-center">
          <img src={appLogo} alt="VaultDesk" className="w-12 h-12 rounded-xl object-contain shadow-sm border border-[#fcd535]/30 mx-auto mb-3" />
          <p className="text-xs font-mono uppercase tracking-wider text-[#d9a206] dark:text-[#fcd535] mb-1">
            Step 3 of 3
          </p>
          <h2 className="text-2xl font-bold text-[#181a20] dark:text-white">Set Up PIN Recovery</h2>
          <p className="text-[#707a8a] text-sm mt-1">
            Add a hint and security questions so you can recover access if you ever forget your PIN.
          </p>
        </div>

        <div className="card p-6 space-y-4">
          <SecurityQuestionsForm
            hint={hint}
            onHintChange={h => { setHint(h); setError('') }}
            questions={questions}
            onQuestionsChange={q => { setQuestions(q); setError('') }}
            disabled={loading}
          />

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-[#f6465d]/10 border border-[#f6465d]/20 text-[#f6465d] text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              className="btn-ghost px-4 text-sm flex items-center gap-1.5"
              onClick={() => { setError(''); setConfirm(''); setStep('confirm-pin') }}
              disabled={loading}
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <button
              type="button"
              className="btn-primary flex-1 py-2.5 font-semibold"
              onClick={handleCreateVault}
              disabled={loading}
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <div className="w-4 h-4 border-2 border-[#181a20]/30 border-t-[#181a20] rounded-full animate-spin" />
                  Encrypting Vault...
                </span>
              ) : (
                <span className="flex items-center justify-center gap-2">
                  <Shield className="w-4 h-4" /> Complete Vault Setup
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

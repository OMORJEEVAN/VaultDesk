import React, { useEffect, useRef } from 'react'
import { Delete, Eye, EyeOff } from 'lucide-react'

interface PinPadProps {
  value: string
  onChange: (next: string) => void
  onComplete?: (pin: string) => void
  disabled?: boolean
  error?: boolean
  shakeKey?: number
  showDigits?: boolean
  onToggleShow?: () => void
  autoFocusKeyboard?: boolean
  compact?: boolean
}

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const

export default function PinPad({
  value,
  onChange,
  onComplete,
  disabled = false,
  error = false,
  shakeKey = 0,
  showDigits = false,
  onToggleShow,
  autoFocusKeyboard = true,
  compact = false
}: PinPadProps): React.ReactElement {
  const valueRef = useRef(value)
  valueRef.current = value
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete
  const completeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (completeTimerRef.current) clearTimeout(completeTimerRef.current)
    }
  }, [])

  const triggerComplete = (pin: string) => {
    if (!onCompleteRef.current) return
    if (completeTimerRef.current) clearTimeout(completeTimerRef.current)
    completeTimerRef.current = setTimeout(() => {
      onCompleteRef.current?.(pin)
    }, 75)
  }

  const handleDigit = (digit: string) => {
    if (disabled) return
    const current = valueRef.current
    if (current.length >= 4) return
    const next = current + digit
    valueRef.current = next
    onChangeRef.current(next)
    if (next.length === 4) {
      triggerComplete(next)
    }
  }

  const handleBackspace = () => {
    if (disabled) return
    const current = valueRef.current
    if (!current.length) return
    const next = current.slice(0, -1)
    valueRef.current = next
    onChangeRef.current(next)
  }

  const handleClear = () => {
    if (disabled) return
    valueRef.current = ''
    onChangeRef.current('')
  }

  useEffect(() => {
    if (!autoFocusKeyboard || disabled) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const activeTag = document.activeElement?.tagName
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault()
        handleDigit(e.key)
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        handleBackspace()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        handleClear()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [autoFocusKeyboard, disabled])

  const btnSize = compact ? 'w-12 h-12 text-lg' : 'w-14 h-14 text-xl'

  return (
    <div className="flex flex-col items-center select-none">
      {/* 4 iPhone-style PIN dots / digits */}
      <div
        key={error ? `shake-${shakeKey}` : 'steady'}
        className={`flex items-center justify-center gap-4 my-2 ${error ? 'animate-shake' : ''}`}
      >
        {[0, 1, 2, 3].map(idx => {
          const filled = idx < value.length
          const char = value[idx]
          if (showDigits) {
            return (
              <div
                key={idx}
                className={`w-10 h-11 rounded-lg border-2 flex items-center justify-center font-mono text-lg font-bold transition-all duration-150 ${
                  error
                    ? 'border-[#f6465d] bg-[#f6465d]/10 text-[#f6465d]'
                    : filled
                    ? 'border-[#d9a206] dark:border-[#fcd535] bg-[#fcd535]/15 text-[#181a20] dark:text-white'
                    : 'border-[#eaecef] dark:border-[#2b3139] bg-[#fafafa] dark:bg-[#0b0e11] text-[#707a8a]'
                }`}
              >
                {filled ? char : ''}
              </div>
            )
          }
          return (
            <div
              key={idx}
              className={`w-4 h-4 rounded-full border-2 transition-all duration-150 ${
                error
                  ? 'border-[#f6465d] bg-[#f6465d]'
                  : filled
                  ? 'border-[#d9a206] dark:border-[#fcd535] bg-[#d9a206] dark:bg-[#fcd535] scale-110'
                  : 'border-[#cdd1d6] dark:border-[#474f59] bg-transparent'
              }`}
            />
          )
        })}
      </div>

      {/* Tactile 3x4 numeric keypad */}
      <div className="grid grid-cols-3 gap-3 mt-4">
        {KEYPAD_ROWS.flat().map(digit => (
          <button
            key={digit}
            type="button"
            disabled={disabled}
            onClick={() => handleDigit(digit)}
            aria-label={`Digit ${digit}`}
            className={`${btnSize} rounded-full font-semibold font-mono flex items-center justify-center
              bg-[#f5f5f5] dark:bg-[#2b3139] hover:bg-[#eaecef] dark:hover:bg-[#363d47]
              text-[#181a20] dark:text-white border border-[#eaecef] dark:border-[#363d47]
              active:bg-[#fcd535] active:text-[#181a20] active:border-[#fcd535] active:scale-95
              disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-100`}
          >
            {digit}
          </button>
        ))}

        {/* Bottom left: show/hide toggle */}
        {onToggleShow ? (
          <button
            type="button"
            disabled={disabled}
            onClick={onToggleShow}
            title={showDigits ? 'Hide PIN' : 'Show PIN'}
            aria-label={showDigits ? 'Hide PIN' : 'Show PIN'}
            className={`${btnSize} rounded-full flex items-center justify-center
              text-[#707a8a] hover:text-[#181a20] dark:hover:text-white
              hover:bg-[#f5f5f5] dark:hover:bg-[#2b3139]
              disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-100`}
          >
            {showDigits ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
          </button>
        ) : (
          <div className={btnSize} />
        )}

        {/* Bottom middle: 0 */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => handleDigit('0')}
          aria-label="Digit 0"
          className={`${btnSize} rounded-full font-semibold font-mono flex items-center justify-center
            bg-[#f5f5f5] dark:bg-[#2b3139] hover:bg-[#eaecef] dark:hover:bg-[#363d47]
            text-[#181a20] dark:text-white border border-[#eaecef] dark:border-[#363d47]
            active:bg-[#fcd535] active:text-[#181a20] active:border-[#fcd535] active:scale-95
            disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-100`}
        >
          0
        </button>

        {/* Bottom right: Backspace */}
        <button
          type="button"
          disabled={disabled || value.length === 0}
          onClick={handleBackspace}
          title="Delete digit"
          aria-label="Delete digit"
          className={`${btnSize} rounded-full flex items-center justify-center
            text-[#707a8a] hover:text-[#181a20] dark:hover:text-white
            hover:bg-[#f5f5f5] dark:hover:bg-[#2b3139]
            active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed transition-all duration-100`}
        >
          <Delete className="w-5 h-5" />
        </button>
      </div>
    </div>
  )
}

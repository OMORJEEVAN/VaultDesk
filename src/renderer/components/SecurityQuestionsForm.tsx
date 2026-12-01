import React from 'react'
import { HelpCircle } from 'lucide-react'
import { PRESET_SECURITY_QUESTIONS } from '@shared/validation'
import type { SecurityQuestionAnswer } from '@shared/types'

const CUSTOM_VALUE = '__custom__'

interface Props {
  hint: string
  onHintChange: (hint: string) => void
  questions: SecurityQuestionAnswer[]
  onQuestionsChange: (next: SecurityQuestionAnswer[]) => void
  disabled?: boolean
}

export default function SecurityQuestionsForm({
  hint,
  onHintChange,
  questions,
  onQuestionsChange,
  disabled = false
}: Props): React.ReactElement {
  const updateItem = (idx: number, patch: Partial<SecurityQuestionAnswer>) => {
    const next = questions.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    onQuestionsChange(next)
  }

  return (
    <div className="space-y-4">
      {/* PIN Hint */}
      <div>
        <label className="block text-xs font-medium text-[#181a20] dark:text-[#eaecef] mb-1">
          PIN Hint <span className="text-[#707a8a] font-normal">(optional)</span>
        </label>
        <input
          type="text"
          className="input h-9 text-sm"
          placeholder="e.g. Last 4 digits of my childhood phone"
          maxLength={150}
          value={hint}
          onChange={e => onHintChange(e.target.value)}
          disabled={disabled}
        />
        <p className="text-[11px] text-[#707a8a] mt-1">
          Shown on the Forgot PIN screen. Never include your actual PIN here.
        </p>
      </div>

      {/* Security Questions */}
      <div className="space-y-3 pt-1 border-t border-[#eaecef] dark:border-[#2b3139]">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#181a20] dark:text-[#eaecef]">
          <HelpCircle className="w-3.5 h-3.5 text-[#d9a206] dark:text-[#fcd535]" />
          Security Questions <span className="text-[#707a8a] font-normal">(for PIN reset without losing data)</span>
        </div>

        {questions.map((item, idx) => {
          const isPreset = PRESET_SECURITY_QUESTIONS.includes(
            item.question as (typeof PRESET_SECURITY_QUESTIONS)[number]
          )
          const selectValue = isPreset ? item.question : CUSTOM_VALUE

          return (
            <div
              key={idx}
              className="p-3 rounded-lg bg-[#fafafa] dark:bg-[#0b0e11] border border-[#eaecef] dark:border-[#2b3139] space-y-2"
            >
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#707a8a]">
                Question {idx + 1}
              </label>

              <select
                className="input h-9 text-xs"
                value={selectValue}
                disabled={disabled}
                onChange={e => {
                  const val = e.target.value
                  updateItem(idx, { question: val === CUSTOM_VALUE ? '' : val })
                }}
              >
                {PRESET_SECURITY_QUESTIONS.map(q => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
                <option value={CUSTOM_VALUE}>Write a custom question...</option>
              </select>

              {selectValue === CUSTOM_VALUE && (
                <input
                  type="text"
                  className="input h-9 text-xs"
                  placeholder="Enter your custom security question"
                  maxLength={200}
                  value={item.question}
                  onChange={e => updateItem(idx, { question: e.target.value })}
                  disabled={disabled}
                />
              )}

              <input
                type="text"
                className="input h-9 text-sm"
                placeholder={`Answer for Question ${idx + 1}`}
                maxLength={200}
                value={item.answer}
                onChange={e => updateItem(idx, { answer: e.target.value })}
                disabled={disabled}
                autoComplete="off"
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

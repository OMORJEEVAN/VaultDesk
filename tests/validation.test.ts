import { describe, it, expect } from 'vitest'
import {
  validateMasterPin,
  getPinStrengthWarning,
  validatePinHint,
  validateSecurityQuestions,
  normalizeSecurityAnswer,
  serializeSecurityAnswers,
  validateMasterPassword,
  validateCredential,
  sanitizeString
} from '../src/shared/validation'

describe('Input Validation', () => {
  describe('validateMasterPin', () => {
    it('accepts a valid 4-digit numeric PIN', () => {
      expect(validateMasterPin('4829').valid).toBe(true)
      expect(validateMasterPin('0075').valid).toBe(true)
    })

    it('rejects PINs shorter or longer than 4 digits', () => {
      expect(validateMasterPin('123').valid).toBe(false)
      expect(validateMasterPin('12345').valid).toBe(false)
      expect(validateMasterPin('').valid).toBe(false)
    })

    it('rejects non-numeric PIN characters', () => {
      expect(validateMasterPin('12a4').valid).toBe(false)
      expect(validateMasterPin('12 4').valid).toBe(false)
    })

    it('flags common sequential or repeated PINs as weak advisory', () => {
      expect(getPinStrengthWarning('1234')).not.toBeNull()
      expect(getPinStrengthWarning('0000')).not.toBeNull()
      expect(getPinStrengthWarning('2580')).not.toBeNull()
      expect(getPinStrengthWarning('4829')).toBeNull()
    })
  })

  describe('validatePinHint', () => {
    it('accepts a descriptive hint that does not contain the PIN', () => {
      expect(validatePinHint('My old locker combo', '4829').valid).toBe(true)
    })

    it('rejects hints that contain the actual 4-digit PIN', () => {
      const res = validatePinHint('Remember 4829 please', '4829')
      expect(res.valid).toBe(false)
    })

    it('rejects hints exceeding 150 characters', () => {
      expect(validatePinHint('x'.repeat(151), '4829').valid).toBe(false)
    })
  })

  describe('validateSecurityQuestions', () => {
    it('accepts two distinct questions with valid answers', () => {
      const res = validateSecurityQuestions([
        { question: 'What was your first pet?', answer: 'Buddy' },
        { question: 'In what city were you born?', answer: 'Dhaka' }
      ])
      expect(res.valid).toBe(true)
    })

    it('rejects fewer than 2 security questions', () => {
      const res = validateSecurityQuestions([
        { question: 'What was your first pet?', answer: 'Buddy' }
      ])
      expect(res.valid).toBe(false)
    })

    it('rejects duplicate security questions', () => {
      const res = validateSecurityQuestions([
        { question: 'What was your first pet?', answer: 'Buddy' },
        { question: 'what was your first pet?', answer: 'Max' }
      ])
      expect(res.valid).toBe(false)
    })

    it('rejects too-short answers', () => {
      const res = validateSecurityQuestions([
        { question: 'What was your first pet?', answer: 'B' },
        { question: 'In what city were you born?', answer: 'Dhaka' }
      ])
      expect(res.valid).toBe(false)
    })

    it('normalizes answers consistently regardless of case or extra spaces', () => {
      expect(normalizeSecurityAnswer('  New   York  ')).toBe('new york')
      expect(serializeSecurityAnswers(['Buddy', ' New  York '])).toBe('["buddy","new york"]')
    })
  })

  describe('validateMasterPassword (legacy)', () => {
    it('accepts a strong password', () => {
      const { valid } = validateMasterPassword('MyStr0ng!Pass#2024')
      expect(valid).toBe(true)
    })
    it('rejects short passwords', () => {
      const { valid, errors } = validateMasterPassword('Short1!')
      expect(valid).toBe(false)
      expect(errors.some(e => e.includes('12 characters'))).toBe(true)
    })
  })

  describe('validateCredential', () => {
    it('accepts valid credential', () => {
      const { valid } = validateCredential({ platformName: 'Google', password: 'pass123' })
      expect(valid).toBe(true)
    })
    it('rejects missing platform name', () => {
      const { valid } = validateCredential({ platformName: '', password: 'pass123' })
      expect(valid).toBe(false)
    })
    it('rejects missing password', () => {
      const { valid } = validateCredential({ platformName: 'Google', password: '' })
      expect(valid).toBe(false)
    })
    it('rejects invalid email', () => {
      const { valid } = validateCredential({ platformName: 'Google', password: 'p', email: 'notanemail' })
      expect(valid).toBe(false)
    })
    it('rejects invalid URL', () => {
      const { valid } = validateCredential({ platformName: 'Google', password: 'p', websiteUrl: 'not-a-url' })
      expect(valid).toBe(false)
    })
  })

  describe('sanitizeString', () => {
    it('removes null bytes', () => {
      expect(sanitizeString('hello\x00world')).toBe('helloworld')
    })
    it('truncates to maxLength', () => {
      expect(sanitizeString('a'.repeat(200), 100)).toHaveLength(100)
    })
    it('returns empty string for non-string input', () => {
      expect(sanitizeString(123)).toBe('')
    })
  })
})

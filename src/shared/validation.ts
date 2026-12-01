// ============================================================
// VaultDesk – Input Validation
// ============================================================

export interface ValidationResult {
  valid: boolean
  errors: string[]
}

export const PRESET_SECURITY_QUESTIONS = [
  'What was the name of your first pet?',
  'In what city were you born?',
  'What was your childhood nickname?',
  "What is your mother's maiden name?",
  'What was the name of your elementary school?',
  'What was the make of your first car?',
  'What is the name of your favorite teacher?'
] as const

const WEAK_PINS = new Set([
  '0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  '0123', '1234', '2345', '3456', '4567', '5678', '6789',
  '9876', '8765', '7654', '6543', '5432', '4321', '3210',
  '2580', '1212', '1010', '2000'
])

// ----------------------------------------------------------------
// 4-Digit Master PIN & Recovery Validation
// ----------------------------------------------------------------
export function validateMasterPin(pin: string): ValidationResult {
  const errors: string[] = []
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
    errors.push('PIN must be exactly 4 numeric digits (0-9).')
  }
  return { valid: errors.length === 0, errors }
}

export function getPinStrengthWarning(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return null
  if (WEAK_PINS.has(pin)) {
    return 'This 4-digit PIN is easy to guess. Consider choosing a less predictable combination.'
  }
  return null
}

export function validatePinHint(hint: string, pin?: string): ValidationResult {
  const errors: string[] = []
  if (hint.length > 150) {
    errors.push('PIN hint must be under 150 characters.')
  }
  if (pin && /^\d{4}$/.test(pin) && hint.includes(pin)) {
    errors.push('PIN hint must not contain your actual 4-digit PIN.')
  }
  return { valid: errors.length === 0, errors }
}

export function validateSecurityQuestions(
  items: { question: string; answer: string }[]
): ValidationResult {
  const errors: string[] = []
  if (!Array.isArray(items) || items.length < 2) {
    errors.push('Please set at least 2 security questions.')
    return { valid: false, errors }
  }
  if (items.length > 3) {
    errors.push('Maximum of 3 security questions allowed.')
  }

  const seenQuestions = new Set<string>()
  items.forEach((item, idx) => {
    const q = typeof item?.question === 'string' ? item.question.trim() : ''
    const a = typeof item?.answer === 'string' ? item.answer.trim() : ''
    if (q.length < 5) {
      errors.push(`Security question ${idx + 1} must be at least 5 characters.`)
    } else if (q.length > 200) {
      errors.push(`Security question ${idx + 1} must be under 200 characters.`)
    } else {
      const normalizedQ = q.toLowerCase()
      if (seenQuestions.has(normalizedQ)) {
        errors.push('Security questions must be distinct.')
      }
      seenQuestions.add(normalizedQ)
    }
    if (a.length < 2) {
      errors.push(`Answer ${idx + 1} must be at least 2 characters.`)
    } else if (a.length > 200) {
      errors.push(`Answer ${idx + 1} must be under 200 characters.`)
    }
  })

  return { valid: errors.length === 0, errors }
}

export function normalizeSecurityAnswer(answer: string): string {
  return answer.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function serializeSecurityAnswers(answers: string[]): string {
  return JSON.stringify(answers.map(normalizeSecurityAnswer))
}

// ----------------------------------------------------------------
// Legacy Master password strength (kept for backward compatibility)
// ----------------------------------------------------------------
export function validateMasterPassword(password: string): ValidationResult {
  const errors: string[] = []
  if (password.length < 12)        errors.push('Must be at least 12 characters.')
  if (!/[A-Z]/.test(password))     errors.push('Must contain at least one uppercase letter.')
  if (!/[a-z]/.test(password))     errors.push('Must contain at least one lowercase letter.')
  if (!/[0-9]/.test(password))     errors.push('Must contain at least one digit.')
  if (!/[^A-Za-z0-9]/.test(password)) errors.push('Must contain at least one special character.')
  return { valid: errors.length === 0, errors }
}

// ----------------------------------------------------------------
// Credential fields
// ----------------------------------------------------------------
export function validateCredential(cred: {
  platformName?: unknown
  email?: unknown
  username?: unknown
  password?: unknown
  websiteUrl?: unknown
}): ValidationResult {
  const errors: string[] = []

  if (!cred.platformName || typeof cred.platformName !== 'string' || cred.platformName.trim().length === 0)
    errors.push('Platform name is required.')
  if (typeof cred.platformName === 'string' && cred.platformName.length > 200)
    errors.push('Platform name must be under 200 characters.')

  if (cred.email && typeof cred.email === 'string') {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(cred.email))
      errors.push('Email address format is invalid.')
  }

  if (cred.websiteUrl && typeof cred.websiteUrl === 'string') {
    try {
      new URL(cred.websiteUrl)
    } catch {
      errors.push('Website URL format is invalid.')
    }
  }

  if (!cred.password || typeof cred.password !== 'string' || cred.password.length === 0)
    errors.push('Password is required.')

  return { valid: errors.length === 0, errors }
}

// ----------------------------------------------------------------
// Category name
// ----------------------------------------------------------------
export function validateCategoryName(name: string): ValidationResult {
  const errors: string[] = []
  if (!name || name.trim().length === 0) errors.push('Category name is required.')
  if (name.length > 100) errors.push('Category name must be under 100 characters.')
  return { valid: errors.length === 0, errors }
}

// ----------------------------------------------------------------
// IPC string sanitization (strip null bytes, limit length)
// ----------------------------------------------------------------
export function sanitizeString(input: unknown, maxLength = 10_000): string {
  if (typeof input !== 'string') return ''
  return input.replace(/\x00/g, '').slice(0, maxLength)
}

export function sanitizeNumber(input: unknown, min: number, max: number): number {
  const n = Number(input)
  if (!isFinite(n)) return min
  return Math.max(min, Math.min(max, Math.floor(n)))
}

export function sanitizeBoolean(input: unknown): boolean {
  return input === true || input === 1 || input === 'true'
}

// ============================================================
// VaultDesk – VaultService
// ============================================================
// Manages the in-memory encryption key and decrypted credential
// cache. All sensitive state lives here and is wiped on lock.
// ============================================================

import { timingSafeEqual } from 'crypto'
import {
  encrypt, decrypt, buildCredentialAAD, buildKeyCheckAAD,
  buildKeyWrapAAD, generateRandomKey
} from '../security/encryption'
import {
  deriveKey, generateSalt, KDF_PARAMS, KDF_ALGORITHM, CURRENT_ENCRYPTION_VERSION
} from '../security/keyDerivation'
import { zeroAll } from '../security/secureMemory'
import {
  getVaultSettings, saveVaultSettings, updateVaultPinWrapping,
  updateVaultRecoveryData, updateVaultLockState, resetDatabase,
  getAllCredentialRows, insertCredential, updateCredentialBlob,
  updateFavoriteFlag, deleteCredentialById, getCredentialRowById
} from './database'
import {
  validateMasterPin, validatePinHint, validateSecurityQuestions,
  serializeSecurityAnswers
} from '../shared/validation'
import type {
  Credential, NewCredential, UpdateCredential, SecurityReport, VaultStatus,
  SetupVaultPayload, VaultUnlockInfo, UnlockResult, SecurityQuestionAnswer
} from '../shared/types'
import { analyzePassword } from '../security/passwordGenerator'

const KEY_CHECK_TEXT = 'VaultDesk-KeyCheck-OK'
const CURRENT_AUTH_VERSION = 2
const MAX_FREE_ATTEMPTS = 5

// ----------------------------------------------------------------
// In-memory vault state (NEVER persisted)
// ----------------------------------------------------------------

let encryptionKey: Buffer | null = null
let cachedCredentials: Credential[] = []
let vaultStatus: VaultStatus = 'locked'

// ----------------------------------------------------------------
// Status & Public Unlock Metadata
// ----------------------------------------------------------------

export function getVaultStatus(): VaultStatus {
  const settings = getVaultSettings()
  if (!settings) return 'uninitialized'
  if (!encryptionKey) return 'locked'
  return 'unlocked'
}

export function getVaultUnlockInfo(): VaultUnlockInfo {
  const settings = getVaultSettings()
  if (!settings) {
    return {
      authMode: 'pin',
      pinHint: '',
      securityQuestions: [],
      hasRecovery: false,
      failedAttempts: 0,
      lockedUntil: null
    }
  }
  const now = Date.now()
  const lockExpiry = settings.lockedUntil ? Date.parse(settings.lockedUntil) : NaN
  const activeLock = !isNaN(lockExpiry) && lockExpiry > now ? settings.lockedUntil : null

  return {
    authMode: settings.authVersion >= 2 ? 'pin' : 'legacy-password',
    pinHint: settings.pinHint ?? '',
    securityQuestions: settings.securityQuestions ?? [],
    hasRecovery: Boolean(
      settings.authVersion >= 2 &&
      settings.recoverySalt &&
      settings.wrappedDekRecovery &&
      settings.securityQuestions.length > 0
    ),
    failedAttempts: settings.failedAttempts ?? 0,
    lockedUntil: activeLock
  }
}

// ----------------------------------------------------------------
// Setup (first run with 4-digit PIN + wrapped DEK + Recovery)
// ----------------------------------------------------------------

async function wrapDekWithPin(dek: Buffer, pin: string): Promise<{
  pinSalt: Buffer
  wrappedDekPin: Buffer
  wrappedDekPinNonce: Buffer
  wrappedDekPinTag: Buffer
}> {
  const pinSalt = generateSalt()
  const pinKek  = await deriveKey(pin, pinSalt, KDF_PARAMS)
  const wrapped = encrypt(pinKek, dek, buildKeyWrapAAD('pin', CURRENT_AUTH_VERSION))
  zeroAll(pinKek)
  return {
    pinSalt,
    wrappedDekPin: wrapped.ciphertext,
    wrappedDekPinNonce: wrapped.nonce,
    wrappedDekPinTag: wrapped.authTag
  }
}

async function wrapDekWithRecovery(
  dek: Buffer,
  securityQuestions: SecurityQuestionAnswer[]
): Promise<{
  questions: string[]
  recoverySalt: Buffer | null
  wrappedDekRecovery: Buffer | null
  wrappedDekRecoveryNonce: Buffer | null
  wrappedDekRecoveryTag: Buffer | null
}> {
  if (!securityQuestions || securityQuestions.length === 0) {
    return {
      questions: [],
      recoverySalt: null,
      wrappedDekRecovery: null,
      wrappedDekRecoveryNonce: null,
      wrappedDekRecoveryTag: null
    }
  }
  const questions = securityQuestions.map(q => q.question.trim())
  const serialized = serializeSecurityAnswers(securityQuestions.map(q => q.answer))
  const recoverySalt = generateSalt()
  const recoveryKek  = await deriveKey(serialized, recoverySalt, KDF_PARAMS)
  const wrapped      = encrypt(recoveryKek, dek, buildKeyWrapAAD('recovery', CURRENT_AUTH_VERSION))
  zeroAll(recoveryKek)
  return {
    questions,
    recoverySalt,
    wrappedDekRecovery: wrapped.ciphertext,
    wrappedDekRecoveryNonce: wrapped.nonce,
    wrappedDekRecoveryTag: wrapped.authTag
  }
}

export async function setupVault(input: SetupVaultPayload | string): Promise<void> {
  const payload: SetupVaultPayload = typeof input === 'string'
    ? { pin: input, hint: '', securityQuestions: [] }
    : input

  const pinVal = validateMasterPin(payload.pin)
  if (!pinVal.valid) throw new Error(pinVal.errors.join(' '))

  const hint = (payload.hint ?? '').trim()
  const hintVal = validatePinHint(hint, payload.pin)
  if (!hintVal.valid) throw new Error(hintVal.errors.join(' '))

  if (payload.securityQuestions.length > 0) {
    const qVal = validateSecurityQuestions(payload.securityQuestions)
    if (!qVal.valid) throw new Error(qVal.errors.join(' '))
  }

  // Generate an independent 256-bit Data Encryption Key (DEK)
  const dek = generateRandomKey()
  const keyCheckAAD = buildKeyCheckAAD(CURRENT_ENCRYPTION_VERSION)
  const { ciphertext, nonce, authTag } = encrypt(dek, KEY_CHECK_TEXT, keyCheckAAD)

  const pinWrap = await wrapDekWithPin(dek, payload.pin)
  const recWrap = await wrapDekWithRecovery(dek, payload.securityQuestions)

  saveVaultSettings({
    salt: pinWrap.pinSalt,
    kdfAlgorithm: KDF_ALGORITHM,
    kdfParameters: JSON.stringify(KDF_PARAMS),
    keyCheckCiphertext: ciphertext,
    keyCheckNonce: nonce,
    keyCheckAuthTag: authTag,
    encryptionVersion: CURRENT_ENCRYPTION_VERSION,
    authVersion: CURRENT_AUTH_VERSION,
    wrappedDekPin: pinWrap.wrappedDekPin,
    wrappedDekPinNonce: pinWrap.wrappedDekPinNonce,
    wrappedDekPinTag: pinWrap.wrappedDekPinTag,
    pinHint: hint,
    securityQuestions: recWrap.questions,
    recoverySalt: recWrap.recoverySalt,
    wrappedDekRecovery: recWrap.wrappedDekRecovery,
    wrappedDekRecoveryNonce: recWrap.wrappedDekRecoveryNonce,
    wrappedDekRecoveryTag: recWrap.wrappedDekRecoveryTag,
    failedAttempts: 0,
    lockedUntil: null
  })

  // Key stays in memory – vault is now unlocked
  encryptionKey = dek
  cachedCredentials = []
  vaultStatus = 'unlocked'

  zeroAll(pinWrap.pinSalt)
  if (recWrap.recoverySalt) zeroAll(recWrap.recoverySalt)
}

// ----------------------------------------------------------------
// Unlock (4-digit PIN v2 with rate limit, or legacy v1 password)
// ----------------------------------------------------------------

function verifyKeyAgainstCheck(key: Buffer, settings: NonNullable<ReturnType<typeof getVaultSettings>>): boolean {
  const aad = buildKeyCheckAAD(settings.encryptionVersion)
  try {
    const decrypted = decrypt(key, {
      ciphertext: Buffer.from(settings.keyCheckCiphertext, 'hex'),
      nonce:      Buffer.from(settings.keyCheckNonce, 'hex'),
      authTag:    Buffer.from(settings.keyCheckAuthTag, 'hex')
    }, aad)
    return decrypted.toString('utf8') === KEY_CHECK_TEXT
  } catch {
    return false
  }
}

async function unwrapDekWithPinSecret(
  secret: string,
  settings: NonNullable<ReturnType<typeof getVaultSettings>>
): Promise<Buffer | null> {
  const salt = Buffer.from(settings.salt, 'hex')
  const params = settings.kdfParameters

  if (settings.authVersion >= 2) {
    const pinKek = await deriveKey(secret, salt, params)
    zeroAll(salt)
    try {
      const dek = decrypt(pinKek, {
        ciphertext: Buffer.from(settings.wrappedDekPin, 'hex'),
        nonce:      Buffer.from(settings.wrappedDekPinNonce, 'hex'),
        authTag:    Buffer.from(settings.wrappedDekPinTag, 'hex')
      }, buildKeyWrapAAD('pin', settings.authVersion))
      zeroAll(pinKek)
      if (!verifyKeyAgainstCheck(dek, settings)) {
        zeroAll(dek)
        return null
      }
      return dek
    } catch {
      zeroAll(pinKek)
      return null
    }
  } else {
    // Legacy v1 vault: password directly derives DEK
    const key = await deriveKey(secret, salt, params)
    zeroAll(salt)
    if (!verifyKeyAgainstCheck(key, settings)) {
      zeroAll(key)
      return null
    }
    return key
  }
}

export async function unlockVault(secret: string): Promise<UnlockResult> {
  const settings = getVaultSettings()
  if (!settings) throw new Error('Vault not initialized.')

  // Enforce lockout cooldown if active
  if (settings.lockedUntil) {
    const lockExpiry = Date.parse(settings.lockedUntil)
    const now = Date.now()
    if (!isNaN(lockExpiry) && lockExpiry > now) {
      const retryAfterSeconds = Math.ceil((lockExpiry - now) / 1000)
      return {
        success: false,
        error: `Too many incorrect attempts. Try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds
      }
    }
  }

  const dek = await unwrapDekWithPinSecret(secret, settings)

  if (!dek) {
    const nextFailed = (settings.failedAttempts ?? 0) + 1
    let lockedUntil: string | null = null
    let retryAfterSeconds: number | undefined
    let remainingAttempts: number | undefined

    if (nextFailed >= MAX_FREE_ATTEMPTS) {
      const waitSeconds = nextFailed >= 10 ? 300 : nextFailed >= 8 ? 60 : 30
      lockedUntil = new Date(Date.now() + waitSeconds * 1000).toISOString()
      retryAfterSeconds = waitSeconds
    } else {
      remainingAttempts = MAX_FREE_ATTEMPTS - nextFailed
    }

    updateVaultLockState(nextFailed, lockedUntil)

    const label = settings.authVersion >= 2 ? 'Incorrect PIN.' : 'Incorrect master password.'
    const error = retryAfterSeconds
      ? `${label} Too many attempts — locked for ${retryAfterSeconds}s.`
      : `${label} ${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining.`

    return { success: false, error, retryAfterSeconds, remainingAttempts }
  }

  if (settings.failedAttempts > 0 || settings.lockedUntil) {
    updateVaultLockState(0, null)
  }

  // Key is valid — load all credentials into memory
  encryptionKey = dek
  cachedCredentials = loadAllCredentials()
  vaultStatus = 'unlocked'
  return { success: true }
}

// ----------------------------------------------------------------
// Forgot PIN / Recovery & Reset Operations
// ----------------------------------------------------------------

async function unwrapDekWithAnswers(answers: string[]): Promise<Buffer | null> {
  const settings = getVaultSettings()
  if (
    !settings ||
    settings.authVersion < 2 ||
    !settings.recoverySalt ||
    !settings.wrappedDekRecovery ||
    settings.securityQuestions.length === 0
  ) {
    return null
  }
  if (answers.length !== settings.securityQuestions.length) return null

  const salt = Buffer.from(settings.recoverySalt, 'hex')
  const serialized = serializeSecurityAnswers(answers)
  const recoveryKek = await deriveKey(serialized, salt, settings.kdfParameters)
  zeroAll(salt)

  try {
    const dek = decrypt(recoveryKek, {
      ciphertext: Buffer.from(settings.wrappedDekRecovery, 'hex'),
      nonce:      Buffer.from(settings.wrappedDekRecoveryNonce, 'hex'),
      authTag:    Buffer.from(settings.wrappedDekRecoveryTag, 'hex')
    }, buildKeyWrapAAD('recovery', settings.authVersion))
    zeroAll(recoveryKek)

    if (!verifyKeyAgainstCheck(dek, settings)) {
      zeroAll(dek)
      return null
    }
    return dek
  } catch {
    zeroAll(recoveryKek)
    return null
  }
}

export async function verifyRecoveryAnswers(answers: string[]): Promise<boolean> {
  const dek = await unwrapDekWithAnswers(answers)
  if (!dek) return false
  zeroAll(dek)
  return true
}

export async function resetPinWithRecovery(
  answers: string[],
  newPin: string
): Promise<{ success: boolean; error?: string }> {
  const pinVal = validateMasterPin(newPin)
  if (!pinVal.valid) return { success: false, error: pinVal.errors.join(' ') }

  const dek = await unwrapDekWithAnswers(answers)
  if (!dek) return { success: false, error: 'Security answers are incorrect.' }

  const settings = getVaultSettings()
  const pinWrap = await wrapDekWithPin(dek, newPin)

  updateVaultPinWrapping({
    salt: pinWrap.pinSalt,
    kdfAlgorithm: KDF_ALGORITHM,
    kdfParameters: JSON.stringify(KDF_PARAMS),
    wrappedDekPin: pinWrap.wrappedDekPin,
    wrappedDekPinNonce: pinWrap.wrappedDekPinNonce,
    wrappedDekPinTag: pinWrap.wrappedDekPinTag,
    authVersion: CURRENT_AUTH_VERSION
  })
  zeroAll(pinWrap.pinSalt)

  // Clear hint if it accidentally matched the newly set PIN
  if (settings && settings.pinHint && settings.pinHint.includes(newPin)) {
    updateVaultRecoveryData({
      pinHint: '',
      securityQuestions: settings.securityQuestions,
      recoverySalt: Buffer.from(settings.recoverySalt, 'hex'),
      wrappedDekRecovery: Buffer.from(settings.wrappedDekRecovery, 'hex'),
      wrappedDekRecoveryNonce: Buffer.from(settings.wrappedDekRecoveryNonce, 'hex'),
      wrappedDekRecoveryTag: Buffer.from(settings.wrappedDekRecoveryTag, 'hex')
    })
  }

  // Unlock vault immediately with recovered DEK
  encryptionKey = dek
  cachedCredentials = loadAllCredentials()
  vaultStatus = 'unlocked'
  return { success: true }
}

export async function changePin(
  currentPin: string,
  newPin: string
): Promise<{ success: boolean; error?: string }> {
  const activeKey = requireKey()
  const pinVal = validateMasterPin(newPin)
  if (!pinVal.valid) return { success: false, error: pinVal.errors.join(' ') }

  const settings = getVaultSettings()
  if (!settings) return { success: false, error: 'Vault not initialized.' }

  const verifiedDek = await unwrapDekWithPinSecret(currentPin, settings)
  if (!verifiedDek) return { success: false, error: 'Current PIN is incorrect.' }

  const keysMatch = verifiedDek.length === activeKey.length && timingSafeEqual(verifiedDek, activeKey)
  zeroAll(verifiedDek)
  if (!keysMatch) return { success: false, error: 'Current PIN verification failed.' }

  const pinWrap = await wrapDekWithPin(activeKey, newPin)
  updateVaultPinWrapping({
    salt: pinWrap.pinSalt,
    kdfAlgorithm: KDF_ALGORITHM,
    kdfParameters: JSON.stringify(KDF_PARAMS),
    wrappedDekPin: pinWrap.wrappedDekPin,
    wrappedDekPinNonce: pinWrap.wrappedDekPinNonce,
    wrappedDekPinTag: pinWrap.wrappedDekPinTag,
    authVersion: CURRENT_AUTH_VERSION
  })
  zeroAll(pinWrap.pinSalt)

  if (settings.pinHint && settings.pinHint.includes(newPin)) {
    updateVaultRecoveryData({
      pinHint: '',
      securityQuestions: settings.securityQuestions,
      recoverySalt: settings.recoverySalt ? Buffer.from(settings.recoverySalt, 'hex') : null,
      wrappedDekRecovery: settings.wrappedDekRecovery ? Buffer.from(settings.wrappedDekRecovery, 'hex') : null,
      wrappedDekRecoveryNonce: settings.wrappedDekRecoveryNonce ? Buffer.from(settings.wrappedDekRecoveryNonce, 'hex') : null,
      wrappedDekRecoveryTag: settings.wrappedDekRecoveryTag ? Buffer.from(settings.wrappedDekRecoveryTag, 'hex') : null
    })
  }

  return { success: true }
}

export async function updateRecoverySettings(
  currentPin: string,
  hint: string,
  securityQuestions: SecurityQuestionAnswer[]
): Promise<{ success: boolean; error?: string }> {
  const activeKey = requireKey()
  const settings = getVaultSettings()
  if (!settings) return { success: false, error: 'Vault not initialized.' }

  const verifiedDek = await unwrapDekWithPinSecret(currentPin, settings)
  if (!verifiedDek) return { success: false, error: 'Current PIN is incorrect.' }

  const keysMatch = verifiedDek.length === activeKey.length && timingSafeEqual(verifiedDek, activeKey)
  zeroAll(verifiedDek)
  if (!keysMatch) return { success: false, error: 'Current PIN verification failed.' }

  const cleanHint = hint.trim()
  const hintVal = validatePinHint(cleanHint, currentPin)
  if (!hintVal.valid) return { success: false, error: hintVal.errors.join(' ') }

  const qVal = validateSecurityQuestions(securityQuestions)
  if (!qVal.valid) return { success: false, error: qVal.errors.join(' ') }

  const recWrap = await wrapDekWithRecovery(activeKey, securityQuestions)
  updateVaultRecoveryData({
    pinHint: cleanHint,
    securityQuestions: recWrap.questions,
    recoverySalt: recWrap.recoverySalt,
    wrappedDekRecovery: recWrap.wrappedDekRecovery,
    wrappedDekRecoveryNonce: recWrap.wrappedDekRecoveryNonce,
    wrappedDekRecoveryTag: recWrap.wrappedDekRecoveryTag
  })
  if (recWrap.recoverySalt) zeroAll(recWrap.recoverySalt)

  return { success: true }
}

export async function migrateLegacyVaultToPin(
  currentPassword: string,
  payload: SetupVaultPayload
): Promise<{ success: boolean; error?: string }> {
  const settings = getVaultSettings()
  if (!settings) return { success: false, error: 'Vault not initialized.' }

  const pinVal = validateMasterPin(payload.pin)
  if (!pinVal.valid) return { success: false, error: pinVal.errors.join(' ') }

  const cleanHint = (payload.hint ?? '').trim()
  const hintVal = validatePinHint(cleanHint, payload.pin)
  if (!hintVal.valid) return { success: false, error: hintVal.errors.join(' ') }

  const qVal = validateSecurityQuestions(payload.securityQuestions)
  if (!qVal.valid) return { success: false, error: qVal.errors.join(' ') }

  const legacyDek = await unwrapDekWithPinSecret(currentPassword, settings)
  if (!legacyDek) return { success: false, error: 'Current password is incorrect.' }

  const pinWrap = await wrapDekWithPin(legacyDek, payload.pin)
  const recWrap = await wrapDekWithRecovery(legacyDek, payload.securityQuestions)

  saveVaultSettings({
    salt: pinWrap.pinSalt,
    kdfAlgorithm: KDF_ALGORITHM,
    kdfParameters: JSON.stringify(KDF_PARAMS),
    keyCheckCiphertext: Buffer.from(settings.keyCheckCiphertext, 'hex'),
    keyCheckNonce: Buffer.from(settings.keyCheckNonce, 'hex'),
    keyCheckAuthTag: Buffer.from(settings.keyCheckAuthTag, 'hex'),
    encryptionVersion: settings.encryptionVersion,
    authVersion: CURRENT_AUTH_VERSION,
    wrappedDekPin: pinWrap.wrappedDekPin,
    wrappedDekPinNonce: pinWrap.wrappedDekPinNonce,
    wrappedDekPinTag: pinWrap.wrappedDekPinTag,
    pinHint: cleanHint,
    securityQuestions: recWrap.questions,
    recoverySalt: recWrap.recoverySalt,
    wrappedDekRecovery: recWrap.wrappedDekRecovery,
    wrappedDekRecoveryNonce: recWrap.wrappedDekRecoveryNonce,
    wrappedDekRecoveryTag: recWrap.wrappedDekRecoveryTag,
    failedAttempts: 0,
    lockedUntil: null
  })

  zeroAll(pinWrap.pinSalt)
  if (recWrap.recoverySalt) zeroAll(recWrap.recoverySalt)

  encryptionKey = legacyDek
  cachedCredentials = loadAllCredentials()
  vaultStatus = 'unlocked'
  return { success: true }
}

export function resetVaultData(): void {
  lockVault()
  resetDatabase()
  vaultStatus = 'uninitialized'
}

// ----------------------------------------------------------------
// Lock
// ----------------------------------------------------------------

export function lockVault(): void {
  // Zero the key buffer before releasing reference
  if (encryptionKey) {
    zeroAll(encryptionKey)
    encryptionKey = null
  }
  // Clear cached decrypted credentials
  cachedCredentials = []
  vaultStatus = 'locked'
}

// ----------------------------------------------------------------
// Credential operations
// ----------------------------------------------------------------

function requireKey(): Buffer {
  if (!encryptionKey) throw new Error('Vault is locked.')
  return encryptionKey
}

function encryptCredential(cred: Omit<Credential, 'id' | 'createdAt' | 'updatedAt' | 'isFavorite'>, id: number): {
  encryptedData: Buffer; nonce: Buffer; authTag: Buffer
} {
  const key = requireKey()
  const aad = buildCredentialAAD(id, CURRENT_ENCRYPTION_VERSION)
  const plaintext = JSON.stringify({
    platformName: cred.platformName,
    websiteUrl:   cred.websiteUrl,
    email:        cred.email,
    username:     cred.username,
    password:     cred.password,
    category:     cred.category,
    tags:         cred.tags,
    notes:        cred.notes
  })
  const { ciphertext, nonce, authTag } = encrypt(key, plaintext, aad)
  return { encryptedData: ciphertext, nonce, authTag }
}

function decryptCredentialRow(row: {
  id: number
  encrypted_data: Buffer
  nonce: Buffer
  authentication_tag: Buffer
  encryption_version: number
  is_favorite: number
  created_at: string
  updated_at: string
}): Credential | null {
  const key = requireKey()
  const aad = buildCredentialAAD(row.id, row.encryption_version)
  try {
    const decryptedBuf = decrypt(key, {
      ciphertext: row.encrypted_data,
      nonce:      row.nonce,
      authTag:    row.authentication_tag
    }, aad)
    const data = JSON.parse(decryptedBuf.toString('utf8'))
    return {
      id:           row.id,
      platformName: data.platformName ?? '',
      websiteUrl:   data.websiteUrl ?? '',
      email:        data.email ?? '',
      username:     data.username ?? '',
      password:     data.password ?? '',
      category:     data.category ?? '',
      tags:         Array.isArray(data.tags) ? data.tags : [],
      notes:        data.notes ?? '',
      isFavorite:   row.is_favorite === 1,
      createdAt:    row.created_at,
      updatedAt:    row.updated_at
    }
  } catch (err) {
    console.error(`[VaultService] Failed to decrypt credential id=${row.id}: ${(err as Error).message}`)
    return null
  }
}

export function loadAllCredentials(): Credential[] {
  const rows = getAllCredentialRows()
  const result: Credential[] = []
  for (const row of rows) {
    const cred = decryptCredentialRow(row)
    if (cred) result.push(cred)
  }
  return result
}

export function getCredentials(): Credential[] {
  requireKey()
  return cachedCredentials
}

export function addCredential(cred: NewCredential): number {
  requireKey()

  // Temporarily insert to get the ID, then encrypt with AAD bound to that ID
  // We do a two-step: insert a placeholder, get ID, re-encrypt with real AAD, update
  const { encryptedData, nonce, authTag } = encryptCredential(cred, 0)
  const tempId = insertCredential({
    encryptedData, nonce, authTag,
    encryptionVersion: CURRENT_ENCRYPTION_VERSION,
    isFavorite: cred.isFavorite
  })

  // Now re-encrypt with the real ID as AAD
  const { encryptedData: ed2, nonce: n2, authTag: a2 } = encryptCredential(cred, tempId)
  updateCredentialBlob(tempId, {
    encryptedData: ed2, nonce: n2, authTag: a2, isFavorite: cred.isFavorite
  })

  const row = getCredentialRowById(tempId)!
  const decrypted = decryptCredentialRow(row)
  if (decrypted) cachedCredentials.unshift(decrypted)
  return tempId
}

export function updateCredential(update: UpdateCredential): void {
  requireKey()
  const existing = cachedCredentials.find(c => c.id === update.id)
  if (!existing) throw new Error(`Credential ${update.id} not found.`)

  const merged: Omit<Credential, 'id' | 'createdAt' | 'updatedAt'> = {
    platformName: update.platformName ?? existing.platformName,
    websiteUrl:   update.websiteUrl   ?? existing.websiteUrl,
    email:        update.email        ?? existing.email,
    username:     update.username     ?? existing.username,
    password:     update.password     ?? existing.password,
    category:     update.category     ?? existing.category,
    tags:         update.tags         ?? existing.tags,
    notes:        update.notes        ?? existing.notes,
    isFavorite:   update.isFavorite   ?? existing.isFavorite
  }

  const { encryptedData, nonce, authTag } = encryptCredential(merged, update.id)
  updateCredentialBlob(update.id, { encryptedData, nonce, authTag, isFavorite: merged.isFavorite })

  // Refresh cache
  const idx = cachedCredentials.findIndex(c => c.id === update.id)
  if (idx !== -1) {
    const row = getCredentialRowById(update.id)!
    const refreshed = decryptCredentialRow(row)
    if (refreshed) cachedCredentials[idx] = refreshed
  }
}

export function deleteCredential(id: number): void {
  requireKey()
  deleteCredentialById(id)
  cachedCredentials = cachedCredentials.filter(c => c.id !== id)
}

export function toggleFavorite(id: number, value: boolean): void {
  requireKey()
  updateFavoriteFlag(id, value)
  const cred = cachedCredentials.find(c => c.id === id)
  if (cred) cred.isFavorite = value
}

// ----------------------------------------------------------------
// Security report (runs on decrypted in-memory cache)
// ----------------------------------------------------------------

export function buildSecurityReport(): SecurityReport {
  requireKey()
  const creds = cachedCredentials

  // Find reused passwords
  const passwordMap = new Map<string, number[]>()
  for (const c of creds) {
    if (!c.password) continue
    if (!passwordMap.has(c.password)) passwordMap.set(c.password, [])
    passwordMap.get(c.password)!.push(c.id)
  }
  const reusedGroups = [...passwordMap.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([password, ids]) => ({ password, ids }))

  const reusedIds = new Set(reusedGroups.flatMap(g => g.ids))

  let strong = 0
  let weak   = 0
  let missing = 0
  for (const c of creds) {
    const { strength } = analyzePassword(c.password)
    if (strength === 'strong' || strength === 'very-strong') strong++
    else weak++
    if (!c.email && !c.username) missing++
  }

  // Duplicate accounts: same platform + email combo
  const seen = new Set<string>()
  let dupes = 0
  for (const c of creds) {
    const key = `${c.platformName.toLowerCase()}|${c.email.toLowerCase()}`
    if (seen.has(key)) dupes++
    else seen.add(key)
  }

  return {
    total: creds.length,
    strong,
    weak,
    reused: reusedIds.size,
    duplicateAccounts: dupes,
    missingInfo: missing,
    reusedGroups
  }
}

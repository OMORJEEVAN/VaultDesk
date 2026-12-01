import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  initDatabase, closeDatabase, getVaultSettings,
  saveVaultSettings, getAllCredentialRows, getDatabasePath
} from '../src/main/database'
import {
  setupVault, unlockVault, lockVault, getVaultStatus, getVaultUnlockInfo,
  verifyRecoveryAnswers, resetPinWithRecovery, changePin,
  updateRecoverySettings, migrateLegacyVaultToPin, resetVaultData,
  addCredential, getCredentials, buildSecurityReport
} from '../src/main/vaultService'
import { encrypt, buildKeyCheckAAD } from '../src/security/encryption'
import { deriveKey, generateSalt, KDF_PARAMS, KDF_ALGORITHM } from '../src/security/keyDerivation'
import type { NewCredential, SetupVaultPayload } from '../src/shared/types'

const TEST_DIR = path.join(__dirname, 'test_vault_data')

const SAMPLE_SETUP: SetupVaultPayload = {
  pin: '4829',
  hint: 'Lucky evening numbers',
  securityQuestions: [
    { question: 'What was the name of your first pet?', answer: 'Buddy' },
    { question: 'In what city were you born?', answer: 'Chittagong' }
  ]
}

describe('VaultService & SQLite Integration', () => {
  beforeEach(async () => {
    if (fs.existsSync(TEST_DIR)) {
      fs.rmSync(TEST_DIR, { recursive: true, force: true })
    }
    fs.mkdirSync(TEST_DIR, { recursive: true })
    await initDatabase(TEST_DIR)
  })

  afterEach(() => {
    lockVault()
    closeDatabase()
    if (fs.existsSync(TEST_DIR)) {
      fs.rmSync(TEST_DIR, { recursive: true, force: true })
    }
  })

  it('initializes as uninitialized', () => {
    expect(getVaultStatus()).toBe('uninitialized')
  })

  it('sets up 4-digit PIN vault with wrapped DEK and recovery without storing secrets in plaintext', async () => {
    await setupVault(SAMPLE_SETUP)

    expect(getVaultStatus()).toBe('unlocked')

    const settings = getVaultSettings()
    expect(settings).not.toBeNull()
    expect(settings?.authVersion).toBe(2)
    expect(settings?.kdfAlgorithm).toBe('argon2id')
    expect(settings?.wrappedDekPin).not.toBe('')
    expect(settings?.wrappedDekRecovery).not.toBe('')
    expect(settings?.pinHint).toBe(SAMPLE_SETUP.hint)
    expect(settings?.securityQuestions).toEqual([
      'What was the name of your first pet?',
      'In what city were you born?'
    ])

    const info = getVaultUnlockInfo()
    expect(info.authMode).toBe('pin')
    expect(info.hasRecovery).toBe(true)

    const rawDbContent = fs.readFileSync(getDatabasePath()).toString('binary')
    expect(rawDbContent.includes(SAMPLE_SETUP.pin)).toBe(false)
    expect(rawDbContent.includes('Buddy')).toBe(false)
    expect(rawDbContent.includes('Chittagong')).toBe(false)
  })

  it('correctly locks and unlocks with 4-digit PIN', async () => {
    await setupVault(SAMPLE_SETUP)

    lockVault()
    expect(getVaultStatus()).toBe('locked')

    const wrongAttempt = await unlockVault('9999')
    expect(wrongAttempt.success).toBe(false)
    expect(wrongAttempt.remainingAttempts).toBe(4)
    expect(getVaultStatus()).toBe('locked')

    const correctAttempt = await unlockVault(SAMPLE_SETUP.pin)
    expect(correctAttempt.success).toBe(true)
    expect(getVaultStatus()).toBe('unlocked')
  })

  it('enforces temporary lockout cooldown after 5 failed PIN attempts', async () => {
    await setupVault(SAMPLE_SETUP)
    lockVault()

    for (let i = 0; i < 4; i++) {
      const res = await unlockVault('0000')
      expect(res.success).toBe(false)
      expect(res.retryAfterSeconds).toBeUndefined()
    }

    const fifth = await unlockVault('0000')
    expect(fifth.success).toBe(false)
    expect(fifth.retryAfterSeconds).toBeGreaterThan(0)

    // Even valid PIN is blocked while cooldown is active
    const blockedCorrect = await unlockVault(SAMPLE_SETUP.pin)
    expect(blockedCorrect.success).toBe(false)
    expect(blockedCorrect.retryAfterSeconds).toBeGreaterThan(0)
  })

  it('recovers and resets forgotten PIN via security questions without losing stored credentials', async () => {
    await setupVault(SAMPLE_SETUP)

    addCredential({
      platformName: 'GitHub',
      websiteUrl: 'https://github.com',
      email: 'dev@example.com',
      username: 'devuser',
      password: 'SuperSecretToken#2026',
      category: 'Developer / Tech',
      tags: ['git'],
      notes: '2FA backup stored elsewhere',
      isFavorite: true
    })

    lockVault()

    // Case-insensitive and whitespace-tolerant answer check
    expect(await verifyRecoveryAnswers(['WRONG', 'Chittagong'])).toBe(false)
    expect(await verifyRecoveryAnswers(['  buddy ', 'chittagong'])).toBe(true)

    const resetResult = await resetPinWithRecovery(['buddy', 'CHITTAGONG'], '7391')
    expect(resetResult.success).toBe(true)
    expect(getVaultStatus()).toBe('unlocked')

    // All credentials remain decryptable
    const creds = getCredentials()
    expect(creds.length).toBe(1)
    expect(creds[0].password).toBe('SuperSecretToken#2026')

    // Old PIN is rejected; new PIN unlocks cleanly
    lockVault()
    expect((await unlockVault(SAMPLE_SETUP.pin)).success).toBe(false)
    expect((await unlockVault('7391')).success).toBe(true)
  })

  it('changes PIN and updates recovery settings cleanly while unlocked', async () => {
    await setupVault(SAMPLE_SETUP)

    const badChange = await changePin('0000', '1357')
    expect(badChange.success).toBe(false)

    const okChange = await changePin(SAMPLE_SETUP.pin, '1357')
    expect(okChange.success).toBe(true)

    const okRec = await updateRecoverySettings('1357', 'Updated hint', [
      { question: 'What was your childhood nickname?', answer: 'Sunny' },
      { question: 'What was the make of your first car?', answer: 'Toyota' }
    ])
    expect(okRec.success).toBe(true)

    lockVault()
    expect((await unlockVault('1357')).success).toBe(true)
    expect(await verifyRecoveryAnswers(['sunny', 'toyota'])).toBe(true)
  })

  it('encrypts credentials with AES-256-GCM and stores NO plaintext in SQLite', async () => {
    await setupVault(SAMPLE_SETUP)

    const secretPassword = 'UltraSecretPassword789!@#'
    const secretNotes = 'Private Banking PIN is 4321'
    const newCred: NewCredential = {
      platformName: 'SwissBank',
      websiteUrl: 'https://swissbank.ch/login',
      email: 'user@swissbank.ch',
      username: 'swiss_user',
      password: secretPassword,
      category: 'Finance / Banking',
      tags: ['bank', 'swiss'],
      notes: secretNotes,
      isFavorite: true
    }

    const id = addCredential(newCred)
    expect(id).toBeGreaterThan(0)

    const creds = getCredentials()
    expect(creds.length).toBe(1)
    expect(creds[0].password).toBe(secretPassword)
    expect(creds[0].notes).toBe(secretNotes)

    const rawDbContent = fs.readFileSync(getDatabasePath()).toString('binary')
    expect(rawDbContent.includes(secretPassword)).toBe(false)
    expect(rawDbContent.includes(secretNotes)).toBe(false)
    expect(rawDbContent.includes('SwissBank')).toBe(false)
    expect(rawDbContent.includes('user@swissbank.ch')).toBe(false)

    const rows = getAllCredentialRows()
    expect(rows.length).toBe(1)
    expect(Buffer.isBuffer(rows[0].encrypted_data)).toBe(true)
    expect(rows[0].encrypted_data.toString('utf8').includes(secretPassword)).toBe(false)
  })

  it('migrates legacy v1 master password vault to 4-digit PIN cleanly', async () => {
    const legacyPw = 'OldLegacyPassword#99'
    const legacySalt = generateSalt()
    const legacyKey = await deriveKey(legacyPw, legacySalt, KDF_PARAMS)
    const kc = encrypt(legacyKey, 'VaultDesk-KeyCheck-OK', buildKeyCheckAAD(1))

    saveVaultSettings({
      salt: legacySalt,
      kdfAlgorithm: KDF_ALGORITHM,
      kdfParameters: JSON.stringify(KDF_PARAMS),
      keyCheckCiphertext: kc.ciphertext,
      keyCheckNonce: kc.nonce,
      keyCheckAuthTag: kc.authTag,
      encryptionVersion: 1,
      authVersion: 1
    })

    expect(getVaultUnlockInfo().authMode).toBe('legacy-password')
    expect((await unlockVault(legacyPw)).success).toBe(true)
    addCredential({
      platformName: 'LegacyService',
      websiteUrl: 'https://legacy.example.com',
      email: 'legacy@example.com',
      username: 'leg',
      password: 'KeepMeSafe!123',
      category: 'Other',
      tags: [],
      notes: '',
      isFavorite: false
    })
    lockVault()

    const migrated = await migrateLegacyVaultToPin(legacyPw, SAMPLE_SETUP)
    expect(migrated.success).toBe(true)
    expect(getVaultUnlockInfo().authMode).toBe('pin')
    expect(getCredentials()[0].password).toBe('KeepMeSafe!123')

    lockVault()
    expect((await unlockVault(SAMPLE_SETUP.pin)).success).toBe(true)
  })

  it('resets vault data cleanly back to uninitialized state', async () => {
    await setupVault(SAMPLE_SETUP)
    expect(getVaultStatus()).toBe('unlocked')

    resetVaultData()
    expect(getVaultStatus()).toBe('uninitialized')
    expect(getVaultSettings()).toBeNull()
  })

  it('detects duplicate accounts and reused passwords in security report', async () => {
    await setupVault(SAMPLE_SETUP)

    const sharedPass = 'SameReusedPassword123!'

    addCredential({
      platformName: 'Google',
      websiteUrl: 'https://accounts.google.com',
      email: 'alice@example.com',
      username: 'alice',
      password: sharedPass,
      category: 'Email',
      tags: [],
      notes: '',
      isFavorite: false
    })

    addCredential({
      platformName: 'GitHub',
      websiteUrl: 'https://github.com',
      email: 'alice@example.com',
      username: 'alice_dev',
      password: sharedPass,
      category: 'Developer / Tech',
      tags: [],
      notes: '',
      isFavorite: true
    })

    addCredential({
      platformName: 'Google',
      websiteUrl: 'https://mail.google.com',
      email: 'alice@example.com',
      username: 'alice_work',
      password: 'UniqueStrongPassword999$#@!',
      category: 'Email',
      tags: [],
      notes: '',
      isFavorite: false
    })

    const report = buildSecurityReport()
    expect(report.total).toBe(3)
    expect(report.reused).toBe(2)
    expect(report.duplicateAccounts).toBe(1)
    expect(report.reusedGroups.length).toBe(1)
    expect(report.reusedGroups[0].password).toBe(sharedPass)
  })

  it('clears in-memory keys and decrypted records on lock', async () => {
    await setupVault(SAMPLE_SETUP)

    addCredential({
      platformName: 'Netflix',
      websiteUrl: 'https://netflix.com',
      email: 'movie@example.com',
      username: 'moviefan',
      password: 'StreamMoviePass2026!',
      category: 'Entertainment',
      tags: [],
      notes: '',
      isFavorite: false
    })

    expect(getCredentials().length).toBe(1)

    lockVault()
    expect(() => getCredentials()).toThrow(/locked/i)
  })
})

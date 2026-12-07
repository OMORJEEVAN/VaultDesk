<div align="center">

<img src="resources/icon.png" alt="VaultDesk Logo" width="110" height="110" />

# VaultDesk

**Standalone Offline Desktop Password Manager for Windows**

[![Platform](https://img.shields.io/badge/Platform-Windows_10_%7C_11_(x64)-0078D6?style=flat&logo=windows&logoColor=white)](https://github.com/OMORJEEVAN/VaultDesk)
[![Framework](https://img.shields.io/badge/Framework-Electron_28_%7C_React_18-61DAFB?style=flat&logo=react&logoColor=black)](https://github.com/OMORJEEVAN/VaultDesk)
[![Language](https://img.shields.io/badge/Language-TypeScript_5-3178C6?style=flat&logo=typescript&logoColor=white)](https://github.com/OMORJEEVAN/VaultDesk)
[![Database](https://img.shields.io/badge/Database-SQLite_(sql.js_WASM)-003B57?style=flat&logo=sqlite&logoColor=white)](https://github.com/OMORJEEVAN/VaultDesk)

[![Auth](https://img.shields.io/badge/Unlock-4--Digit_PIN_%2B_Recovery-FCD535?style=flat)](https://github.com/OMORJEEVAN/VaultDesk)
[![Encryption](https://img.shields.io/badge/Encryption-AES--256--GCM_%7C_Argon2id-10B981?style=flat)](https://github.com/OMORJEEVAN/VaultDesk)
[![Privacy](https://img.shields.io/badge/Privacy-100%25_Offline_%7C_Zero_Telemetry-0ecb81?style=flat)](https://github.com/OMORJEEVAN/VaultDesk)
[![Tests](https://img.shields.io/badge/Tests-Vitest_Suite-brightgreen?style=flat&logo=vitest&logoColor=white)](https://github.com/OMORJEEVAN/VaultDesk)
[![License](https://img.shields.io/badge/License-MIT-blue?style=flat)](LICENSE)

<br />

*VaultDesk is an offline desktop password manager for Windows built with Electron, React, TypeScript, and SQLite. Credentials are encrypted locally on disk using AES-256-GCM and a 256-bit Data Encryption Key wrapped by Argon2id.*

</div>

---

## Key Features

- **4-Digit PIN Unlock**: Circular numeric keypad and physical keyboard input (`0-9`, `Backspace`, `Escape`), automatic submission on the 4th digit, visibility toggle, mismatch shake animation, and failed-attempt cooldown lockouts.
- **Forgot PIN Recovery**: Optional PIN hint and 2 security questions that independently wrap the 256-bit Data Encryption Key (DEK), letting you reset a forgotten PIN without losing stored passwords, plus a confirmed Reset Vault option.
- **Zero-Knowledge Encryption**: All credential fields are serialized and encrypted with `AES-256-GCM` before storage. The 256-bit DEK is wrapped via Argon2id ($m=65536\text{ KiB}$, $t=3$, $p=4$) with 32-byte random salts.
- **Local WebAssembly SQLite**: Uses `sql.js` with atomic temporary-file writes (`vaultdesk.db.tmp` &rarr; `vaultdesk.db`) and `PRAGMA secure_delete = ON`, requiring zero C++ build tools.
- **Isolated Dev Storage**: Development runs (`npm run dev`) store settings and `vaultdesk.db` inside local `./vault_data/` (gitignored) instead of `%APPDATA%`, so newly cloned repositories always start cleanly at setup.
- **Clipboard & Context Menu Support**: Native right-click Cut/Copy/Paste/Select All across all inputs and safe clipboard auto-clear that only wipes copied VaultDesk secrets after the configured delay.
- **Dark & Light Themes**: High-contrast dark mode (`#0b0e11` / `#1e2329` / `#fcd535`) and light mode (`#ffffff` / `#eaecef` / `#d9a206`) with centered `max-w-4xl` layout.
- **In-Memory Global Search**: Instant search (`Ctrl+K`) across platforms, emails, usernames, URLs, categories, tags, and notes without persisting unencrypted search indexes.
- **Password Generator & Security Audit**: CSPRNG password generation (`crypto.randomBytes` with rejection sampling and Fisher-Yates shuffle), local Shannon entropy scoring, reused password detection, and encrypted `.db` backup/restore.

---

## Technical Architecture

| Component | Technology | Details |
|---|---|---|
| Desktop Shell | Electron 28.3.3 | Sandboxed renderer, `contextIsolation: true`, `nodeIntegration: false`, native right-click Edit menu |
| Renderer UI | React 18 + TypeScript 5 | Custom `PinPad`, `SecurityQuestionsForm`, Lucide icons, Tailwind CSS 3 |
| Build Tooling | Vite 5 + electron-vite 2 | Fast HMR in development, bundled production output in `out/` |
| Database | SQLite via `sql.js` 1.12 | WebAssembly SQLite engine, atomic persistence, `v1` &rarr; `v2` schema migrations |
| Key Derivation | Argon2id (`argon2` 0.41) | $m=65536\text{ KiB}$, $t=3$, $p=4$, 32-byte CSPRNG salts |
| Encryption & Wrapping | AES-256-GCM (Node `crypto`) | 256-bit DEK wrapped by PIN KEK & Recovery KEK; 12-byte random nonces, 16-byte tags, AAD binding |
| Windows Packaging | electron-builder 24 | Multi-size Windows icon (`16..256`), NSIS installer & standalone portable `.exe` |
| Testing | Vitest 1.6 | Unit and integration suite covering encryption, KDF, validation, PIN lockout, and recovery |

---

## Cryptographic Architecture

```
                 [ 256-bit Random DEK ]
              (AES-256-GCM + AAD per record)
                ▲                        ▲
   wrapped_dek  │                        │ wrapped_dek
    (pin AAD)   │                        │ (recovery AAD)
     Argon2id(4-Digit PIN)     Argon2id(Normalized Answers)
```

1. **No Plaintext Secrets on Disk**: PINs, security answers, KEKs, the DEK, and credential fields are never stored unencrypted in SQLite or logs.
2. **Non-Destructive Recovery**: Validating your security questions unwraps the existing DEK so you can assign a new 4-digit PIN without losing or re-encrypting stored accounts.
3. **Cooldown Lockout**: `failed_attempts` and `locked_until` persist in SQLite, enforcing temporary lockouts after 5 consecutive wrong PIN guesses (`30s` at 5, `60s` at 8, `300s` at 10+).
4. **Tamper Rejection**: Every ciphertext carries a 16-byte GCM tag and Additional Authenticated Data (`vaultdesk:credential:<id>:v1`, `vaultdesk:keywrap:pin:v2`, `vaultdesk:keywrap:recovery:v2`).
5. **Memory Hygiene**: Locking the vault or closing the window zeroes in-memory key buffers (`fill(0)`) and discards cached records.

---

## Vault Storage Paths

Development builds and packaged Windows `.exe` builds store their databases separately:

| Mode | Database Directory | Behavior |
|---|---|---|
| Development (`npm run dev`) | `<repo>/vault_data/` | Isolated per cloned directory (gitignored) |
| Packaged `.exe` (`release/`) | `%APPDATA%\vaultdesk\` | Persists across `.exe` updates and rebuilds |

To transfer passwords between development mode and the packaged `.exe`, use **Settings &rarr; Export Backup** in one and **Settings &rarr; Import Backup** in the other (or set the same folder via **Settings &rarr; Change Vault Location**).

---

## Getting Started (Development)

### Prerequisites
- Windows 10 or 11 (64-bit)
- Node.js 20+ LTS

### Setup & Run
```powershell
git clone https://github.com/OMORJEEVAN/VaultDesk.git
cd VaultDesk

# Install packages, extract Electron binary, and generate multi-resolution resources/icon.ico
npm install

# Launch development app
npm run dev
```

Note: Editing files in `src/` immediately reflects in `npm run dev`, **not** in any previously built `release\VaultDesk 1.0.0.exe` until you rebuild `release\` (see below).

---

## Building the Windows `.exe` (`release/` Directory)

Compiled binaries in `release/` are excluded from Git (via `.gitignore`) because packaged Electron executables (`85–170 MB`) exceed GitHub's 100 MB file limit. Running `npm install` only installs npm packages into `node_modules/` — it does not compile `release/`.

To generate `release\` locally (or update `release\VaultDesk 1.0.0.exe` after pulling or editing code):

```powershell
cd D:\VaultDesk
npm run dist:win
```

`npm run dist:win` regenerates `resources/icon.ico`, compiles `out/` via `electron-vite build`, and outputs two fresh Windows executables in `D:\VaultDesk\release\`:

- `release\VaultDesk Setup 1.0.0.exe` — NSIS Windows Installer (custom install location, Start Menu & Desktop shortcuts)
- `release\VaultDesk 1.0.0.exe` — Standalone portable executable

If the rebuilt `.exe` opens an older AppData vault from a previous version, either unlock with your previous master password to run the **Upgrade to 4-Digit PIN** flow, or click **Reset Vault & Start Fresh** (or delete `%APPDATA%\vaultdesk`).

---

## Keyboard & PIN Controls

| Input / Shortcut | Action |
|---|---|
| `0 - 9` / `Backspace` | Enter or delete PIN digits on Setup / Unlock |
| `Ctrl + K` / `Cmd + K` | Focus global search |
| `Ctrl + V` / Right-Click | Paste into any input field |
| `Escape` | Clear PIN / close modal / clear search |
| `Enter` | Submit recovery, login, or save form |

---

## Testing

```powershell
npm test
npm run typecheck
```

Test suites live in `tests/`:
- `encryption.test.ts` — AES-256-GCM encryption, unique nonces, tamper rejection, AAD mismatch rejection
- `keyDerivation.test.ts` — Argon2id determinism and salt uniqueness
- `passwordGenerator.test.ts` — CSPRNG character constraints and Shannon entropy calculation
- `validation.test.ts` — 4-digit PIN rules, weak PIN checks, hint validation, security question normalization
- `vaultService.test.ts` — DEK wrapping, SQLite zero-plaintext check, 5-attempt lockout, security recovery reset, legacy v1 migration, and vault reset

---

## Limitations & Security Disclosures

- **Process Memory Forensics**: While buffers are zeroed (`fill(0)`) on lock, JavaScript's garbage collector cannot guarantee instantaneous physical RAM erasure against kernel-level memory dumps while unlocked.
- **Zero-Knowledge Recovery**: There is no cloud account or backdoor reset. If both your 4-digit PIN and your security question answers are lost, stored entries cannot be decrypted and the vault can only be wiped (`Reset Vault`).

---

## License

<<<<<<< HEAD
This project is licensed under the <a href="LICENSE" target="_blank" rel="noopener noreferrer">MIT License</a>.
=======
This project is licensed under the [MIT License](https://github.com/OMORJEEVAN/VaultDesk?tab=MIT-1-ov-file).
>>>>>>> 734bf88f905beda6a0ea9dfbff391aaffbede087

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

*VaultDesk is a local, production-grade desktop password vault for Windows featuring iPhone-style 4-digit PIN unlock, non-destructive Forgot PIN recovery, zero telemetry, and strict application-level cryptographic isolation.*

</div>

---

## 🌟 Key Features

-  **4-Digit PIN Unlock**: Tactile 3&times;4 circular keypad and full keyboard support (`0–9`, `Backspace`, `Escape`), auto-submission on the 4th digit, dot visibility toggle, wrong-PIN shake feedback, and progressive cooldown protection.
- **Forgot PIN Recovery (Hint + Security Questions)**: Configure an optional **PIN Hint** and **2 Security Questions & Answers** during setup. Answering your security questions cryptographically unwraps the vault key so you can assign a new 4-digit PIN **without losing any saved credentials** (plus a confirmed **Reset Vault** fallback).
- **Zero-Knowledge DEK Encryption**: A random 256-bit Data Encryption Key (`DEK`) encrypts all credential fields (`AES-256-GCM`), while both your 4-digit PIN and your normalized recovery answers independently wrap the `DEK` via **Argon2id** ($m=65536\text{ KiB}$, $t=3$, $p=4$).
- **Local SQLite Database (WebAssembly)**: Powered by `sql.js` (SQLite compiled to WebAssembly) with atomic `.tmp` &rarr; rename persistence and `PRAGMA secure_delete = ON`. Zero native C++ build dependencies.
- **Isolated Cloned-Repo Dev Storage**: Development runs (`npm run dev`) store settings and `vaultdesk.db` inside local `./vault_data/` (gitignored) instead of global `%APPDATA%`, so every freshly cloned repository starts cleanly on the first-time setup screen.
- **Binance Design System (Dark & Light)**: High-contrast themes anchored on `#fcd535` yellow brand accents, `#0b0e11` canvas floor, `#1e2329` dark surfaces, `#ffffff` / `#eaecef` crisp light surfaces, and centered `max-w-4xl` layout ergonomics.
- **Instant In-Memory Global Search**: Search across platforms, emails, usernames, URLs, categories, tags, and notes (`Ctrl + K`) without writing plaintext indexes to disk.
- **CSPRNG Password Generator & Security Dashboard**: Generates unbiased passwords using Node.js `crypto.randomBytes` + Fisher-Yates shuffle, calculates local Shannon entropy scores, and flags weak or reused passwords.
- **Encrypted Backup & Legacy Migration**: Export/import encrypted `.db` vault archives and seamlessly upgrade older v1 master-password vaults to the 4-digit PIN system in-app.

---

## 🏗️ Technical Architecture

| Component | Technology | Description |
|---|---|---|
| **Desktop Shell** | Electron 28.3.3 | Sandboxed renderer, `contextIsolation` enabled, `nodeIntegration` disabled |
| **Renderer Frontend** | React 18 + TypeScript 5 | Reactive UI, custom iOS-style `PinPad`, Lucide icons, Tailwind CSS 3 |
| **Build System** | Vite 5 + electron-vite 2 | Fast HMR in development, optimized bundles in production |
| **Database** | SQLite via `sql.js` 1.12 | WebAssembly SQLite engine with schema migrations (`v1` &rarr; `v2`) |
| **Key Derivation** | Argon2id (`argon2` 0.41) | Memory-hard KDF ($m=65536\text{ KiB}$, $t=3$, $p=4$) with 32-byte CSPRNG salts |
| **Key Wrapping & Encryption** | AES-256-GCM (Node `crypto`) | Independent 256-bit DEK wrapped separately by PIN KEK & Recovery KEK; 12-byte random nonces, 16-byte tags, and AAD binding |
| **Packaging & Installer** | electron-builder 24 | Windows NSIS installer (`VaultDesk Setup 1.0.0.exe`) & portable executable (`VaultDesk 1.0.0.exe`) |
| **Automated Testing** | Vitest 1.6 | Unit and integration test suite covering KDF, AES-GCM, PIN lockout, and recovery |

---

## 🔐 Cryptographic Architecture & Recovery Flow

```
                 [ 256-bit Random DEK ]
              (AES-256-GCM + AAD per record)
                ▲                        ▲
   wrapped_dek  │                        │ wrapped_dek
    (pin AAD)   │                        │ (recovery AAD)
     Argon2id(4-Digit PIN)     Argon2id(Normalized Answers)
```

### Security Invariants
1. **Plaintext Absence**: Neither your 4-digit PIN, security answers, derived KEKs, `DEK`, nor credential fields are ever written in plaintext to SQLite or logs.
2. **Non-Destructive PIN Recovery**: Answering your security questions unwraps the exact same 256-bit `DEK`, allowing you to re-wrap it under a new 4-digit PIN while keeping all stored passwords intact.
3. **Brute-Force Rate Limiting**: Persisted `failed_attempts` and `locked_until` timestamps enforce cooldown delays (`30s` after 5 wrong PINs, `60s` after 8, `300s` after 10+).
4. **Tamper & Record-Swap Rejection**: 16-byte GCM auth tags and AAD binding (`vaultdesk:credential:<id>:v1`, `vaultdesk:keywrap:pin:v2`, `vaultdesk:keywrap:recovery:v2`) prevent tampering or cross-record swaps.
5. **Memory Hygiene**: On vault lock (`Lock Vault`, auto-lock inactivity, or window close), key buffers are zeroed via `fill(0)` and in-memory credential caches are cleared.

---

## 📁 Vault Storage Locations (Important)

VaultDesk intentionally separates **development** storage from **installed desktop app** storage:

| Mode | Default Vault Directory | Purpose |
|---|---|---|
| **Development (`npm run dev`)** | `<project-folder>/vault_data/` | Isolated per cloned directory & gitignored, so cloning to a new folder always starts fresh |
| **Packaged `.exe` (`release/`)** | `%APPDATA%\vaultdesk\` | Persistent Windows user data directory so your passwords survive `.exe` updates |

> [!TIP]
> Because development mode (`./vault_data/`) and the packaged `.exe` (`%APPDATA%\vaultdesk\`) use separate storage paths by default, credentials created in `npm run dev` won't automatically appear inside `VaultDesk 1.0.0.exe` (and an older `.exe` vault in `%APPDATA%\vaultdesk` won't overwrite your fresh dev clone). To move data between them, use **Settings &rarr; Export Backup / Import Backup**, or click **Settings &rarr; Change Vault Location**.

---

##  Getting Started (Development)

### Prerequisites
- Windows 10 or 11 (64-bit)
- Node.js 20+ LTS

### Installation & First Launch
```powershell
# 1. Clone the repository
git clone https://github.com/OMORJEEVAN/VaultDesk.git
cd VaultDesk

# 2. Install dependencies (automatically runs scripts/setup-electron.ps1)
npm install

# 3. Verify tests & TypeScript (optional)
npm test
npm run typecheck

# 4. Launch VaultDesk in development mode
npm run dev
```

*(If `electron-vite dev` ever reports `Error: Electron uninstall`, run `npm run postinstall` once to extract/configure the local `node_modules\electron` binary dynamically.)*

---

## 📦 Building the Windows `.exe` Installer & Portable App

Whenever you pull or modify source code, `release/` must be rebuilt so `VaultDesk 1.0.0.exe` and `VaultDesk Setup 1.0.0.exe` include the latest changes:

```powershell
# Navigate to the project root
cd D:\VaultDesk

# Compile main, preload, & renderer bundles and package Windows executables
npm run dist:win
```

Once finished, two updated executables will be created inside `D:\VaultDesk\release\`:

1. **`release\VaultDesk Setup 1.0.0.exe`** — Standard Windows NSIS installer (lets you choose install directory and creates Start Menu + Desktop shortcuts).
2. **`release\VaultDesk 1.0.0.exe`** — Standalone portable `.exe` (runs directly without installation).

> [!NOTE]
> If you previously installed or ran an older version of the `.exe` and want a brand-new 4-digit PIN vault in the packaged app:
> - **Keep existing passwords & upgrade**: Open the rebuilt `.exe`, unlock with your previous master password when prompted (**Legacy password vault detected**), and complete the **Upgrade to 4-Digit PIN** wizard.
> - **Start completely fresh**: Click **Reset Vault & Start Fresh** on the unlock screen (or delete `%APPDATA%\vaultdesk` before launching the `.exe`).

---

##  Global Shortcuts & PIN Controls

| Shortcut / Input | Function |
|---|---|
| `0 – 9` / `Backspace` | Enter or delete 4-digit PIN digits on Setup / Unlock |
| `Ctrl + K` / `Cmd + K` | Focus Global Instant Search |
| `Escape` | Clear PIN / dismiss modal dialogs |
| `Enter` | Submit recovery, login, or credential form |

---

##  Automated Testing

```powershell
# Run the Vitest unit and integration suite
npm test

# Run TypeScript typechecking
npm run typecheck
```

Test coverage includes:
- `tests/encryption.test.ts` — AES-256-GCM roundtrips, unique nonces, tamper rejection, and AAD binding
- `tests/keyDerivation.test.ts` — Argon2id salt uniqueness and key derivation determinism
- `tests/passwordGenerator.test.ts` — CSPRNG character sets, ambiguous filtering, and Shannon entropy scoring
- `tests/validation.test.ts` — 4-digit PIN format & weak PIN advisories, PIN hint checks, security question/answer normalization, and credential sanitization
- `tests/vaultService.test.ts` — DEK wrapping setup, SQLite zero-plaintext verification, 5-attempt PIN lockout cooldown, security-question recovery reset, legacy v1 migration, and full vault reset

---

## 🛡️ Limitations & Security Disclosures

- **Process Memory Forensic Protection**: While in-memory key buffers are zeroed on lock (`buffer.fill(0)`), JavaScript garbage-collected runtimes cannot guarantee instantaneous physical RAM erasure against low-level kernel memory dumps.
- **Zero-Knowledge Recovery**: VaultDesk has no server-side reset. If both your 4-digit PIN and your security question answers are forgotten, stored credentials cannot be recovered — only a full vault reset (`RESET`) is possible.

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

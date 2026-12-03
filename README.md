# FinVault Budget

A browser-based financial planner deployed as a static site with GitHub Pages. The interface uses React and Material UI; Vite builds the site.

## Development

Requires Node.js 20 or newer.

```sh
npm ci
npm run dev
npm test
npm run build
```

The production files are written to `dist/`. The `Deploy FinVault to GitHub Pages` workflow builds and deploys on pushes to `main`; set the repository's Pages source to **GitHub Actions**.

## Sign-in and data protection

The sign-in screen accepts a GitHub personal access token as its password; the username is fixed to `admin` and is not shown. Both users need a token that can access the data repository. Create a fine-grained token limited to that repository, with **Contents: Read and write** permission. The token is sent directly from the browser to GitHub and held in app memory only; FinVault does not save it. Because this is a static browser app, the token cannot be hidden from someone inspecting the browser. Do not use a token on an untrusted device.

Workbook contents remain encrypted with AES-GCM. A random workspace key encrypts the workbook data, and a PBKDF2-SHA-256 key derived from the token protects that workspace key. When connecting an existing workspace for the first time, enter the previous workspace password once to re-wrap the key with the token. This does not re-encrypt or modify the workbook data.

Sign out or reload the page to clear the token from memory. Keep the token safe, and use **Update Access Token** in the menu before revoking or replacing it; the current token is required to unlock the encrypted workspace key. A lost token can make the workbooks unreadable.

The app accesses `sachithdissanayaka99/FinVault-Budget` by default. Override this at build time with `VITE_GITHUB_OWNER` and `VITE_GITHUB_REPO` if the private data repository is different. Never put a personal access token in source code or commit it to the repository.

## Workbook files

The app creates the encrypted data files on first setup:

- `data/users.xlsx`
- `data/salary.xlsx` (salary, allocations, and monthly history)
- `data/occasions.xlsx` (occasion budgets and expenses)
- `data/loans.xlsx` (loans and payment history)
- `data/chat.xlsx`
- `data/custom_modules.xlsx` and one `data/custom_<id>.xlsx` per existing custom module
- `data/.vault.json` (encrypted workspace key metadata)

The old plaintext `budget_database.xlsx` is not migrated or overwritten. If it or incomplete data files already exist, back them up and resolve them before setting up the encrypted workbooks.

## Project structure

- `index.html`: app shell and static markup.
- `src/main.jsx`: React and Material UI entry point, rendering the existing application markup.
- `css/`: app styles and theme overrides.
- `js/db/`: GitHub Contents API, Excel serialization, schemas, and initial provisioning.
- `js/core/`: shared utilities, encryption, and PDF export.
- `js/ui/`: navigation, drawers, modals, and notifications.
- `js/modules/`: sign-in and the salary, occasions, loans, and chat features.

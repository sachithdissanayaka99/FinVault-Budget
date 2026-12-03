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

If an encrypted workbook is missing while the workspace key exists, sign-in recreates an empty workbook for that database and keeps the remaining workbooks intact. Records from a deleted workbook are not recoverable by recreating it; restore them from GitHub history or a backup. Do not delete `data/.vault.json`: if it is missing while encrypted workbooks remain, the app refuses to overwrite the existing data.

The old plaintext `budget_database.xlsx` is not migrated or overwritten. If it exists, back it up and resolve it before setting up the encrypted workbooks.

## Planning behavior

- Income entries can be one-time, every minute, hourly, daily, monthly, or yearly. Forecasts count scheduled receipts in the selected calendar month; the accrued figure is an estimate based on the device's current time, not a bank-confirmed balance.
- Allocations and contributions are managed in **Expenses**. New or edited allocations are checked against projected income after existing allocations, scheduled loan payments, and occasion budgets.
- Loan schedules support minute, hour, day, and month intervals. Due status uses the browser's local time, and recorded payments appear in the loan payment history.
- Occasion payments are stored with their payment date and month so an early payment reduces the remaining event budget in its due month. Avoid entering the same cost as both an allocation and an occasion or loan commitment.

## Email reminders

The app has an in-app loan reminder center. It checks schedules when the workspace opens and while it remains open, shows unread reminders on the bell, and clears a reminder after its payment is recorded. Read or clear reminders from the notification center. These are not email or operating-system notifications, and do not run while the app is closed.

Automatic email reminders are not currently available. GitHub Pages only serves the app while a user visits it, so browser-side JavaScript cannot reliably send reminders when the app is closed or the device is offline. Reliable scheduled email needs a separate background service and an email provider; adding a browser-only email client would provide best-effort reminders, not dependable delivery.

## Project structure

- `index.html`: app shell and static markup.
- `src/main.jsx`: React and Material UI entry point, rendering the existing application markup.
- `css/`: app styles and theme overrides.
- `js/db/`: GitHub Contents API, Excel serialization, schemas, and initial provisioning.
- `js/core/`: shared utilities, encryption, and PDF export.
- `js/ui/`: navigation, drawers, modals, and notifications.
- `js/modules/`: sign-in and the salary, occasions, loans, and chat features.

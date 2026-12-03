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

## Deployments and backup downloads

**Deployments preserve all existing databases and records.** There is no automatic archive, move, or reset on deployment or sign-in.

- Sign-in loads existing encrypted workbooks and creates only missing databases. If you manually delete or move a workbook into backups, only that absent workbook is recreated empty; available workbooks are not overwritten. Keep `data/.vault.json` in place to preserve access to the encryption key.
- Previously created, indexed backups remain available under **Menu → Database backups**. Download individual encrypted Excel/key files or a JSON bundle containing all archived files and their manifest. Keep the password/token that protected the key at backup time. There is no automatic backup deletion or in-app restore; manually moved files are not automatically added to the backup index.
- Changes only under `data/` or `backups/` do not trigger Pages deployments.

The sign-in token needs repository **Contents: Read and write** permission to save records and recreate missing files. Backups have the repository's visibility; use a private data repository when appropriate. Download important backups to another device as well.

If a workbook is deleted outside the app during a session, a save recreates it from that session's current in-memory records. This does not recover records that were never loaded. Normal independent edits still merge; incompatible edits stop rather than silently overwrite data.

## Planning behavior

- Income entries can be one-time, every minute, hourly, daily, monthly, or yearly. Forecasts count scheduled receipts in the selected calendar month; the accrued figure is an estimate based on the device's current time, not a bank-confirmed balance.
- All income sources remain editable in **Salary**, including sources with no receipts in the selected month. Accrued totals count only receipts in that calendar month up to the device's current time; refresh to recalculate. The first receipt is at the configured start time.
- Recurring income continues across months without archiving or saving monthly snapshots. Salary no longer has Archive Month, Save Snapshot, or manual history-editing controls; existing historical records are retained in the workbook and overview.
- Allocations and contributions are managed in **Expenses**, with custom expense types, optional sub-types and due dates. Payment status is calculated from the actual paid amount; **Pay / Partial** records a full or partial contribution.
- Income, expense, loan and occasion changes are checked against the relevant monthly income forecast. A red warning requires explicit **Save anyway** confirmation for a plan that increases an over-budget amount; actual payments can still be recorded.
- The month selectors in Salary, Expenses, Occasions and Loans share one planning period and refresh all views. Forecasts use recurring income, allocations, outstanding scheduled installments and occasion item deadlines, plus payments already made in the month.
- Loan schedules support minute, hour, day, and month intervals. Partial payments retain the installment's due date until fully paid, and late payments never skip unpaid installments. Forecasts stop at payoff and cap the final installment to the remaining balance. Revert payments in reverse recording order to restore their exact prior balance and due date.
- Occasion payments are stored with their payment date and month. Itemized expenses reserve their own due month; the unassigned portion of the occasion budget reserves its event month. Early payments reduce later obligations, but payments made in a due month do not release that month's reserved funds. Avoid entering the same cost as both an allocation and a separate occasion or loan commitment.

## Workspace notes

The floating bottom-right button opens **Workspace Notes**, with multiline notes, edit, delete, and refresh. Existing messages remain available as notes. Notes continue to use the encrypted `data/chat.xlsx` workbook for backwards compatibility; no plaintext note storage or data migration is required.

## Email reminders

The app has an in-app payment reminder center for loans, allocation deadlines, and occasion expense deadlines. It checks schedules when the workspace opens and once per minute while open, shows unread reminders on the bell, and clears a reminder after full payment. Partial payments leave it active. Select **Pay / Partial** from a reminder to record a payment; read or dismiss reminders without marking the underlying task paid. Date-only legacy deadlines use 23:59 local time. These are not email or operating-system notifications, and do not run while the app is closed.

Automatic email reminders are not currently available. GitHub Pages only serves the app while a user visits it, so browser-side JavaScript cannot reliably send reminders when the app is closed or the device is offline. Reliable scheduled email needs a separate background service and an email provider; adding a browser-only email client would provide best-effort reminders, not dependable delivery.

## Project structure

- `index.html`: app shell and static markup.
- `src/main.jsx`: React and Material UI entry point, rendering the existing application markup.
- `css/`: app styles and theme overrides.
- `js/db/`: GitHub Contents API, Excel serialization, schemas, and initial provisioning.
- `js/core/`: shared utilities, encryption, and PDF export.
- `js/ui/`: navigation, drawers, modals, and notifications.
- `js/modules/`: sign-in and the salary, occasions, loans, and chat features.

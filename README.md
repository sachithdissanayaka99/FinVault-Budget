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

The sign-in screen accepts a GitHub personal access token as its password; the username is fixed to `admin` and is not shown. Both users need a token that can access the data repository. Create a fine-grained token limited to that repository, with **Contents: Read and write** permission. The token is sent directly from the browser to GitHub. To keep you signed in across refreshes and browser restarts, FinVault remembers it for 24 hours in this browser's IndexedDB, encrypted with a device-local, non-exportable AES-GCM key. No plaintext token is saved to localStorage or the repository. This is not protection against someone controlling your browser or same-origin scripts; use only a trusted device.

Workbook contents remain encrypted with AES-GCM. A random workspace key encrypts the workbook data, and a PBKDF2-SHA-256 key derived from the token protects that workspace key. When connecting an existing workspace for the first time, enter the previous workspace password once to re-wrap the key with the token. This does not re-encrypt or modify the workbook data.

Refreshing restores the workspace without requesting the password again, unless the original 24-hour session has expired or access has been revoked. Refreshing does not extend the expiry. The app checks expiration while open and when returning to the tab. **Sign out** removes saved access and signs out other open tabs supporting BroadcastChannel; expired or unreadable sessions are discarded. If browser storage is blocked, the app explicitly warns that sign-in cannot be remembered. Clearing site data also removes the saved session. Keep the token safe, and use **Update Access Token** before revoking or replacing it; this updates remembered access without extending the session. A lost token can make the workbooks unreadable.

Token replacement validates, reads, and writes using the **new** token, so an already-revoked old GitHub token does not prevent replacement in an unlocked session. The old value is only used locally to unlock the existing encryption key; it is not sent to GitHub during replacement. The active token changes only after GitHub confirms the key update. Other open tabs supporting BroadcastChannel adopt the newly remembered access without reloading unsaved financial edits. Repeated update clicks are blocked while an update is running. A replacement still requires access to the configured repository and **Contents: Read and write** permission; a rejected replacement leaves the current token and saved sign-in unchanged.

Sign-in is not tied to a device. Each browser needs the complete current token on its first sign-in and keeps its own 24-hour session; signing in on the development computer does not sign in a phone. Password managers may still autofill an older value after token rotation. Credential fields disable keyboard capitalization, autocorrection, and spell checking. Pasted tokens have whitespace and invisible clipboard separators removed without changing letter case; other unsupported characters are rejected before contacting GitHub. Previous workspace passwords are not normalized. A GitHub 401 means GitHub rejected the submitted credential, not that the phone needs its own database. Repository permission failures use a separate message.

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

- New income defaults to monthly renewal; one-time, every minute, hourly, daily, monthly, and yearly schedules remain available. Forecasts count scheduled receipts in the selected calendar month; the accrued figure is an estimate based on the device's current time, not a bank-confirmed balance.
- All income sources remain editable in **Salary**, including sources with no receipts in the selected month. Accrued totals count only receipts in that calendar month up to the device's current time; refresh to recalculate. The first receipt is at the configured start time.
- Recurring income continues across months without archiving or saving monthly snapshots. Salary no longer has Archive Month, Save Snapshot, or manual history-editing controls; existing historical records are retained in the workbook and overview.
- Income and expense plans accept a start month and an optional inclusive end month; leave the end blank for ongoing plans. Use January through December for a year, or span multiple years. The income receipt anchor controls its existing minute/hour/day/month/year schedule; the range limits the months in which it applies.
- Editing a plan uses **Apply Changes From**: earlier months retain their original amounts and details. Saving replaces any scheduled changes from that month onward. Income receipt timing is not restarted by an amount-only edit. Deleting a plan explicitly removes all its months and history.
- Allocations and contributions are managed in **Expenses**, with custom expense types, optional sub-types and due dates. Payment status is calculated from the actual paid amount; **Pay / Partial** records a full or partial contribution.
- Expense targets repeat monthly within their range, while actual payments are stored independently for each month. Expense deadlines repeat on the configured day/time, clamping to the last day of shorter months without changing the original anchor. Existing single-month allocations stay single-month until explicitly renewed. Recorded payments remain accounted for even if a later edit ends the plan early.
- Income, expense, loan and occasion changes are checked against the relevant monthly income forecast. A red warning requires explicit **Save anyway** confirmation for a plan that increases an over-budget amount; actual payments can still be recorded.
- Range changes check every month in a bounded range. Ongoing plans check the next 12 months from their effective start and known saved planning dates and range boundaries; they cannot guarantee that an indefinite plan stays affordable forever.
- The month selectors in Salary, Expenses, Occasions and Loans share one planning period and refresh all views. Forecasts use recurring income, allocations, outstanding scheduled installments and occasion item deadlines, plus payments already made in the month.
- Loan schedules support minute, hour, day, and month intervals. Partial payments retain the installment's due date until fully paid, and late payments never skip unpaid installments. Forecasts stop at payoff and cap the final installment to the remaining balance. Revert payments in reverse recording order to restore their exact prior balance and due date.
- Occasion payments are stored with their payment date and month. Itemized expenses reserve their own due month; the unassigned portion of the occasion budget reserves its event month. Early payments reduce later obligations, but payments made in a due month do not release that month's reserved funds. Avoid entering the same cost as both an allocation and a separate occasion or loan commitment.
- Occasion cards, budget/execution totals, the Overview occasion balance/list, and occasion PDF sections show only events dated in the selected month and year. New occasions default to that month; saving or moving an event selects its target month. Old unpaid budgets do not automatically carry into later monthly forecasts; overdue reminders remain available. Explicit item deadlines and actual payments still count in their own due/payment months, even when different from the event month.

## Workspace notes

The floating bottom-right button opens **Workspace Notes**, with multiline notes, edit, delete, and refresh. Existing messages remain available as notes. Notes continue to use the encrypted `data/chat.xlsx` workbook for backwards compatibility; no plaintext note storage or data migration is required.

## Mobile layout

Salary and Expenses use the same record cards and header action placement as Loans and Occasions. On screens narrower than 640px, remaining table records become labelled cards with visible action buttons instead of requiring sideways scrolling. Desktop tables keep their columns and consistently aligned action groups; action columns remain visible while scrolling wide tables. Mobile and touch controls use larger touch targets, forms avoid input zoom, and navigation, notes, and dialogs account for screen safe areas.

## Email reminders

The app has an in-app overdue reminder center for loans, allocation deadlines, occasion expense deadlines, and unplanned occasion budget remaining at the event deadline. It checks when the workspace opens, once per minute while open, on returning to the tab, and when opening Notifications. Unread reminders appear on the bell; full payment clears the matching reminder and partial payment leaves it active. Monthly expenses retain separate overdue reminders for each unpaid month. Select **Pay / Partial** to pay the reminder's month even when viewing a different month; read or dismiss reminders without marking the underlying task paid. Unassigned occasion budgets offer **Plan expenses**. Date-only legacy deadlines use 23:59 local time. These are not email or operating-system notifications, and do not run while the app is closed.

Automatic email reminders are not currently available. GitHub Pages only serves the app while a user visits it, so browser-side JavaScript cannot reliably send reminders when the app is closed or the device is offline. Reliable scheduled email needs a separate background service and an email provider; adding a browser-only email client would provide best-effort reminders, not dependable delivery.

## Project structure

- `index.html`: app shell and static markup.
- `src/main.jsx`: React and Material UI entry point, rendering the existing application markup.
- `css/`: app styles and theme overrides.
- `js/db/`: GitHub Contents API, Excel serialization, schemas, and initial provisioning.
- `js/core/`: shared utilities, encryption, and PDF export.
- `js/ui/`: navigation, drawers, modals, and notifications.
- `js/modules/`: sign-in and the salary, occasions, loans, and chat features.

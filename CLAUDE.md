# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Budget Analyzer is a **local-first personal finance PWA**: bank/cash/investment
accounts, money-in/out transactions, categories with monthly per-category
budgets, net worth and monthly cash-flow overview. The app is **scoped to one
account at a time** (or to all of them combined) — see "Account scope" below.
It is a static single-page app deployed to GitHub Pages and installed on a phone
as a PWA. There is **no backend** — all data lives in the browser's IndexedDB on
the device, and the only persistence/portability mechanism is JSON
export/import (Settings, opened from a row on the Accounts tab).

## Commands

```bash
npm run dev                  # Vite dev server (service worker disabled — see note)
npm run build                # tsc -b project references, then vite build -> dist/
npm run preview              # serve the production build locally
npm run typecheck            # type-check without emitting
```

There is no test runner or linter configured yet. Type-checking via `tsc`
(strict, with `noUnusedLocals`/`noUnusedParameters`) is the only automated gate;
run `npm run build` to validate a change end-to-end.

## Deployment

Push to `main` → `.github/workflows/deploy.yml` builds and publishes `dist/` to
GitHub Pages. Live at `https://mosk0vich314.github.io/budgetAnalyzer/`.

**The base path is hard-coded as `/budgetAnalyzer/`** in `vite.config.ts` (and
in absolute URLs in `index.html`). It must match the repo name; changing the
repo name means updating `base` there and the PWA `scope`/`start_url`. GitHub
Pages must be set to "GitHub Actions" as the source (Settings → Pages), not a
branch.

## Cache-busting / service worker (important)

This project intentionally uses `vite-plugin-pwa` with `registerType:
'autoUpdate'` so that **stale cached scripts can never shadow a new release** —
the historical pain point with hand-rolled service workers. Do not add a manual
service worker or manual file-versioning. Workbox content-hashes every asset and
generates `sw.js` at build time; the new SW takes over on next load
(`clientsClaim` + `cleanupOutdatedCaches`). The service worker is **disabled in
`npm run dev`** (`devOptions.enabled: false`); test PWA/offline behavior with
`npm run build && npm run preview`.

## Account scope

Overview, Activity and Budgets show **one account at a time**. The active
account lives in `settings.activeAccountId` (persisted, so the app reopens
where it was left); `null` — or an id whose account is gone — means the
combined "All accounts" view. `store.scope` (a `Scope` from `selectors.ts`)
is the derived value every screen should read, and `store.activeAccount` the
resolved `Account`. The switcher pill (`components/AccountSwitcher.tsx`) is
rendered by `App.tsx` above the three scoped tabs; Accounts and Settings stay
global and show no pill.

The rule that makes this simple: **inside one account nothing is ever
converted.** Every transaction is stored in its account's currency, so a
scoped view is native-currency throughout and `Scope.currency` is the account's
currency. Only the combined scope converts, into `settings.baseCurrency`. So
`missingRates` warnings are meaningful only in the combined view.

Categories are **global**, but their limits are per scope: `Category.budgets[accountId]`
is the limit in *that account's* currency, while `Category.monthlyBudget` is
the all-accounts limit in base currency. `categoryBudget(category, scope)`
picks the right one — never read either field directly. A category with no
limit on the active account is tracked but uncapped there (same as a 0 limit),
which is why upgrading from v4 leaves per-account budgets empty until the user
sets them.

## Correcting a balance

Real life drifts from the app, so any account can be reconciled:
`components/BalanceAdjust.tsx` asks for the balance the bank actually shows and
writes the difference as a normal, dated, deletable transaction flagged
`adjustment: true` — never a silent edit of `openingBalance`, which would
rewrite history and leave no trace. `balanceCorrection(current, target)` in
`selectors.ts` is the (pure) maths; the sheet only renders it. It is reachable
from the Overview hero while scoped to an account, and from the account's edit
sheet under Accounts.

Adjustments are **excluded from cash flow and budgets** exactly like transfer
legs — `isFlow(t)` is the single predicate both go through, so any new
aggregate must use it rather than testing `transferId` on its own. The reason:
the amount is by definition unexplained, so booking it as income or spend would
invent a data point. Money the user *can* explain belongs in a normal
transaction (salary → money in; moving money between own accounts → transfer),
which is why the adjust sheet has no category picker.

## Entering other currencies

A transaction can be typed in any currency; what is stored is always the
account-currency amount (`amount`), with the typed one kept in
`originalAmount`/`originalCurrency` for display. The conversion uses the
**ECB rate for that transaction's own date**: `fetchDailyRate` in `rates.ts`,
driven by the `useDailyRate` hook (`components/useDailyRate.ts`), looked up
as soon as the form has a foreign currency (and for transfers between accounts
in different currencies). This is the **one place the app goes online
unprompted**; the request carries only two currency codes and a date.

- Rates are daily reference rates (~30 currencies, published around 16:00 CET
  on working days). Weekends, holidays and early-today resolve to the previous
  working day, and the form says which day it used.
- Lookups are cached in `localStorage` (`budget-analyzer:daily-rates`), not
  IndexedDB: the cache is disposable and is not in backups. Offline, the
  nearest saved rate for the pair is used and labelled as such.
- `settings.rates` is only the fallback when the lookup fails (a currency the
  ECB doesn't publish, or offline with nothing saved).
- With no rate at all the form will not save until the account-currency amount
  is typed — a silent 1:1 conversion would invent data. The typed amount always
  wins over the rate, since banks add their own margin.

## Trends, review and tuning

Budgets answer "how am I doing right now"; the Trends tab answers "what does
this actually cost me, month after month", and gives the two ways to act on
that. It is scoped like the other three scoped tabs.

`components/Trends.tsx` charts each category's spend per budget cycle against
its limit and its average (`components/TrendChart.tsx`), over a 3 / 6 / 12
cycle window. Two entry points hang off it:

- **`components/MonthReview.tsx`** — the last *completed* cycle: under or over,
  the per-category breakdown, and what was spent outside the budget entirely.
  It is also promoted once per cycle from the Overview hero, gated on
  `settings.lastReviewedPeriod`, which holds the `Period.start` the user last
  worked through. Losing that field loses nothing but the prompt.
- **`components/BudgetTuner.tsx`** — sets limits from actual averages
  (`CategoryTrend.suggested` = average + 10% headroom, rounded to a clean step).
  Rows start unticked; nothing is ever applied silently.

**Fixed costs.** A category whose spend is the same every cycle (rent, a
subscription: `isFixedCost` in insights.ts, at least three completed cycles
all within 5% of their average) sets `CategoryTrend.fixed`. It gets no pace
comparison (`cyclePace` returns null: rent paid on the 2nd is not "ahead of
pace", it is paid) and no headroom in its suggested limit. One missed or
doubled payment makes it variable again, which errs towards the ordinary
treatment.

**Income categories.** A category with no limit whose net for the cycle is
money *in* (salary) is not spending: Budgets lists it under "Money in", and
Trends leaves it out. The maths is unchanged; this is presentation only.

Both write through `withCategoryBudget`, so a limit set here lands in exactly
the same field the Budgets form would have used — per-account when scoped, the
global limit otherwise.

**A limit is recurring, not a pot.** "Adding budget" after an under-spend
raises the category's monthly limit from now on; the app stores one limit per
category and has no per-cycle allowance to top up. The review says this in
plain words rather than implying the surplus rolls over, because a UI that
implied otherwise would be describing data the app does not keep.

### Charts

No chart library — the bars are positioned elements, not SVG, because the cards
are fluid-width on a phone and a stretched viewBox squashes bar widths and
corner radii along with everything else.

The app's four tile colors are **not** usable as a categorical palette (denim
and turquoise are indistinguishable; a validator run puts the pair at ΔE 12
for normal vision, below the 15 floor). So identity never rides on bar color:
each chart is one series, one fill, with the category's emoji tile beside it.
The only second fill is the over-budget state, and that pair *was* checked for
color-blind separation — it also never carries meaning alone, since the card
caption says how many cycles went over in words. Reference lines are labelled
in place (`Limit €420`, `Avg €432`) so there is no legend to match by color,
and tapping any bar reads its value out above the chart, so no value is
reachable only by hover.

## Architecture

Data flows in one direction: **IndexedDB → store → React components → store
mutations → IndexedDB**, with the store re-reading the whole DB after every
write. The dataset is small (one person's finances), so this "reload everything"
approach is deliberate — it keeps state trivially consistent. Don't introduce
optimistic local mutation of the React arrays; go through the store.

- `src/types.ts` — domain model (`Account`, `Transaction`, `Category`,
  `BackupFile`). **All money is stored as integer cents**, never floats.
  Transactions reference a category via `categoryId` (`category` is a legacy
  free-text field kept only for importing pre-v2 backups). A transfer between
  own accounts is **two linked transactions** (an 'out' and an 'in' leg)
  sharing a `transferId`; legs are excluded from cash-flow and budget maths, as
  are balance corrections (`adjustment: true`) — see "Correcting a balance".
  `AppSettings` carries `baseCurrency` + `rates` (1 unit of currency X =
  `rates[X]` units of base) and `activeAccountId` (the account scope).
  `Transaction.amount` is **always in its account's currency**; when the user
  types an amount in another currency the converted value is stored in
  `amount` and the typed one in `originalAmount`/`originalCurrency` (display
  only, so a later rate change never rewrites history).
- `src/money.ts` — the *only* boundary between cents and human strings, and
  between currencies. `parseAmountToCents` (tolerant of `.`/`,` decimal
  styles), `formatCents` (Intl currency), `toBaseCents` / `convertCents` /
  `hasRate` (conversion via `settings.rates`; a missing rate falls back to 1:1
  and the dashboard warns). Any new amount input/display must go through these.
  `formatCents` keeps the phone's number format but forces thousands
  grouping (Italian skips it on four-digit amounts).
- `src/dates.ts` — every date shown goes through `formatDate`, which is
  English (`en-GB`) because every word in the UI is: formatting with the
  phone's language put "dic" beside English labels. "Today" as YYYY-MM-DD is
  `localISODate()` — never `toISOString().slice(0, 10)`, which is UTC's day
  and a day behind in Italy until 1–2 a.m.
- `src/rates.ts` — currency picker list, `fetchRates` (Frankfurter/ECB, free,
  keyless; fills `settings.rates` only when the user taps "Get latest rates"),
  `rebaseRates` for switching base currency without losing manual rates, and
  `fetchDailyRate` — see "Entering other currencies".
- `src/db.ts` — IndexedDB access via `idb`. Single source of truth. Note
  `deleteAccount` **cascades** to its transactions *and the partner legs of
  their transfers*, `deleteTransaction` on a transfer leg deletes both legs,
  but `deleteCategory` **orphans** transactions (clears `categoryId`) —
  removing a budget must never delete spending history. `deleteAccount` also
  strips that account's entries from every `Category.budgets` and resets
  `activeAccountId` so the app is never scoped to a gone account.
  `replaceAll` backs import. Bumping the schema requires raising `DB_VERSION`
  and handling `upgrade` (currently at v5: v1→v2 adds the `categories` store
  and runs `deriveCategories`; v2→v3 adds a single-record `settings` store
  seeded with `monthStartDay: 1`; v3→v4 backfills `baseCurrency: 'EUR'` +
  `rates: {}`; v4→v5 backfills `activeAccountId: null` and `Category.budgets`).
  App preferences go through `getSettings` / `putSettings`.
- `src/migrate.ts` — `deriveCategories`: turns legacy free-text
  `transaction.category` strings into `Category` records and backfills
  `categoryId`. Shared by the DB upgrade and old-backup import so neither path
  loses categories.
- `src/selectors.ts` — pure derived calculations (account balance = opening
  balance + signed transactions; net worth; per-month flow; `categorySpend` /
  `budgetSummary` for per-category budgets). Keep computation here, not in
  components. Also home to `Scope`, `accountScope`/`allScope`,
  `scopedTransactions`, `txScopedAmount` and `categoryBudget`; `monthlyFlow`,
  `categorySpend` and `budgetSummary` all take an optional trailing `scope`
  and express their result in `scope.currency` (defaulting to the combined
  base-currency scope). `isFlow` decides what counts as income/spend (skipping
  transfer legs and adjustments) and `balanceCorrection` derives a
  reconciliation. `computeTotals` stays all-accounts-only and reports
  `missingRates` for the dashboard warning. Budgets track **net outflows**:
  money out adds to a category's spend, money **in** assigned to the category
  (refund/reimbursement) subtracts from it; transfer legs are skipped
  everywhere. Categories with `monthlyBudget === 0` are tracked but uncapped.
  The budget cycle is a configurable window, not the calendar month:
  `periodAt(monthStartDay, offset)` returns any cycle's `{ start, end }` range
  and `currentPeriod` is just `offset` 0, so history addresses past cycles
  through the same maths the current one uses. Budget spend/“left” are
  computed over a period (cash-flow views like `monthlyFlow` stay on calendar
  months). `withCategoryBudget` is the write mirror of `categoryBudget` —
  **every** place that sets a limit goes through it, so the Budgets form, the
  month-in-review and the tuner can never disagree about which field a limit
  lands in.
- `src/insights.ts` — history and tuning, built on selectors.ts: `recentPeriods`
  (the last N cycles, oldest first), `categoryTrends` (per-cycle spend per
  category plus average, peak, `timesOver` and a suggested limit),
  `budgetedTotals` (the same roll-up across every budgeted category),
  `cyclePace` and `reviewPeriod` (how one completed cycle went). Three rules
  hold the numbers honest and must survive any edit here:
  **(1)** only the *current* limit is stored, never the limit a category had in
  March — so past cycles are measured against today's number and the UI says
  so; **(2)** the running cycle is excluded from every average, and compared
  only against a pro-rated share of it (`cyclePace`), because measuring a
  half-finished cycle against a whole-cycle average calls everything “under”
  until the last day; **(3)** a cycle that ended before the scope's first
  transaction is `blank`, not zero — padding history with zeroes would halve
  every average.
- `src/store.tsx` — `StoreProvider` / `useStore`: holds accounts, transactions,
  categories, and `settings` in React state, exposes async mutations that write
  then `reload()`. Also derives `activeAccount` / `scope` and exposes
  `setActiveAccount`. `saveCategories` writes several categories in one
  transaction — retuning limits after a review is one decision, not a burst.
- `src/backup.ts` — JSON export (download) and import (validates the
  `app: 'budget-analyzer'` marker, then `replaceAll`). This is the user's only
  backup; treat the file format as a stable contract and version it
  (`BACKUP_VERSION`, currently 7 — includes `categories` with per-account
  `budgets`, `settings` with currency fields, `activeAccountId` and
  `lastReviewedPeriod`, transfer legs, balance corrections, and any
  `originalAmount`/`originalCurrency` on transactions).
- `src/App.tsx` + `src/components/*` — floating-pill bottom-tab UI (Overview /
  Accounts / Activity / Budgets / Trends — five tabs at most, so Settings has
  no tab: it opens from a row at the bottom of Accounts and keeps the Accounts
  tab lit), with the account-scope pill above the four scoped tabs. Edit
  forms are bottom sheets. A list of many like entries (a day of Activity,
  Overview's recent activity) is one surface with hairlines between rows
  (`.row-list.grouped`), not a stack of separate cards.
  Mobile-first; CSS uses `env(safe-area-inset-*)` for installed-PWA display.
  Shared category presentation (tile colors, emoji choices) lives in
  `src/components/ui.ts`; SVG icons in `src/components/icons.tsx`.
  Every bottom sheet renders through `components/Sheet.tsx` (dialog role,
  Escape, focus trap, focus returned to the opener) — don't hand-roll a
  `sheet-backdrop`. Rows that open something are `<button>`s, never a
  clickable `<li>`.
- Colors: use the named tokens in `:root` of `index.css`, not raw hex.
  **Orange (`--accent`) means "the one action to take on this screen"** —
  never decoration, selection or a data fill; selection is `--selected`
  (denim). One orange button per screen. A budget 90%+ used shows in ochre
  (`--warn`, `.bar-fill.near`) before it turns red when over.
- With no accounts, Overview is a first-run screen (add an account, or
  restore a backup) rather than a dashboard of zeros.

### Conventions

- New account `kind`, category, or transaction fields: update `types.ts`, then
  the `byKind` map in `selectors.ts`, the relevant forms, and bump the backup
  `version` **and** `DB_VERSION` (with an `upgrade` branch) if the stored shape
  changes.
- IDs are `crypto.randomUUID()` via `newId()` in `store.tsx`.
- The app icon is a single file, `public/app-icon.png`, used as-is (manifest
  declares it `purpose: 'any'` only — deliberately no maskable variant, so the
  OS doesn't crop/pad it). To change the icon, replace that one PNG: **square,
  512×512, and well under 2 MB**. vite-plugin-pwa fails the build if any
  precached asset exceeds 2 MiB (`workbox.maximumFileSizeToCacheInBytes`), so an
  oversized icon breaks the deploy. `public/favicon.svg` is the browser-tab icon.
- Changing the icon does NOT refresh it on an already-installed phone PWA — the
  home-screen icon is cached; the user must remove and re-add the app.

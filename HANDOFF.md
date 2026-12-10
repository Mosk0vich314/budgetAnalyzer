# Handoff — design audit and currency entry (all shipped)

Date: 2026-12-10 23:49 · Machine: Berserker314 · Branch: wip/2026-12-10-design-audit · Last commit: 8a0c9f3

## Goal
Make the Budget Analyzer PWA easier to read and use on a phone (a two-pass
design audit), and make it possible to enter money in currencies other than
the account's own. All of it is finished, committed to `main` and deployed to
https://mosk0vich314.github.io/budgetAnalyzer/. This handoff only records the
state; there is no half-done work.

## Done
All on `main`, deployed (GitHub Actions "Deploy to GitHub Pages" succeeded each time):
- `8d0779a` Accessibility and colour:
  - New `src/components/Sheet.tsx` used by every bottom sheet: dialog role, Escape closes, Tab stays inside, focus goes back to the opener.
  - Tappable rows are `<button>`s.
  - `--muted` darkened to #4f6f78; colours named as tokens in `:root` of `src/index.css`.
  - Orange (`--accent`) is used only for the one action per screen; selection uses `--selected` (denim).
- `a7f63e7` Per-date ECB exchange rate when a transaction is typed in another currency, and for transfers between accounts in different currencies:
  - The lookup is `fetchDailyRate` in `src/rates.ts` (Frankfurter API, cached in localStorage `budget-analyzer:daily-rates`); the form uses the `src/components/useDailyRate.ts` hook and `RateNote` in `src/components/Transactions.tsx`.
  - With no rate at all, Save is blocked until the account-currency amount is typed.
- `97985b3` Dates and numbers, Budgets, Trends, tabs:
  - `src/dates.ts`: all dates in English (`formatDate`), and today's date in local time (`localISODate`), which fixes the UTC midnight bug.
  - `formatCents` always shows a thousands separator.
  - Activity filters wrap instead of being cut off.
  - Salary is listed under "Money in" in Budgets.
  - Fixed costs are detected (`isFixedCost` in `src/insights.ts`): no pace note and no 10% headroom in the tuner.
  - Activity is grouped by day into one block (`.row-list.grouped`).
  - Five tabs: Settings now opens from a row on Accounts.
  - `prefers-reduced-motion` CSS added.
- `8a0c9f3` Polish:
  - Review sheet wording ("On budget" / "Under by X"; "Raise limits by up to X").
  - Tuner says "Raise to" / "Lower to" instead of using colours.
  - Trends amounts labelled "Limit".
  - Budgets 90% or more used show in ochre (`--warn`, `.bar-fill.near`).
  - No all-caps labels; list amounts use tabular digits.
  - First-run welcome on Overview; Settings makes Import the orange button when the app is empty.
- CLAUDE.md records all of these rules (sections "Entering other currencies" and "Trends, review and tuning", and the Architecture bullets).

## In progress
- Nothing. The working tree was clean before this handoff commit.

## Decisions
- **Daily ECB rate** for the transaction's date, not a live rate — free, no API key (a key would be public in a static app). The user approved this.
- **This is the one place the app goes online by itself**; the request carries only two currency codes and a date. A typed bank amount always wins over the rate.
- **Dates in English (en-GB), numbers in the phone's own format** with grouping forced: the UI words are English, and a decimal comma is a convention, not a second language.
- **A fixed cost** means at least 3 completed cycles all within 5% of their average. One odd month makes it ordinary again.
- **Near-limit colour is ochre, not orange**, because orange means "act here".
- **Settings has no tab** (five tabs at most). It opens from the "Currency and backup" row on Accounts, and the Accounts tab stays lit.
- **The dark review banner on Overview stays dark** on purpose: it is the one prompt that should stand out.
- **The user approves each push to `main`** (pushing deploys). Commit messages end with a Co-Authored-By line.

## Next steps
1. Delete this `wip/2026-12-10-design-audit` branch once the handoff has been read — it only adds HANDOFF.md on top of `main` (`git push origin --delete wip/2026-12-10-design-audit`).
2. Ask the user which backlog feature to start next (none is started):
   - Recurring transactions (salary, rent, subscriptions).
   - Sorting options in Activity (today it is newest first only).
   - Storing limit history, so Trends and the month review stop measuring past cycles against today's limit.
3. Optional: run `npx update-browserslist-db@latest` (the build warns that caniuse-lite is 6 months old).

## Open questions
- Which of the three backlog features comes next?
- The Overview "In this month" / "Out this month" cards still use the calendar month while budgets use the cycle. Only the label was clarified ("Left until <date>"). Should the cards follow the cycle too?

## How to check the state
- `git log --oneline -6` on `main` should show 8a0c9f3, 97985b3, a7f63e7, 8d0779a.
- `npm install && npm run build` must exit 0 (`tsc -b` is the only automated check; there are no tests).
- Run it in a browser: `npm run dev -- --port 5199`. For test data, import a backup under Accounts → Currency and backup → Import backup.
- Deploy status: `gh run list --branch main --limit 3`.

## Not in this handoff
- `seed.json`, a synthetic six-month backup used for browser testing, lives only in this PC's temporary folder (`%LOCALAPPDATA%\Temp\claude\...\scratchpad`). On another PC, export a backup from the app instead.
- `node_modules` and `dist` are not committed, as usual; run `npm install`.
- No secrets are involved: the rate API needs no key.

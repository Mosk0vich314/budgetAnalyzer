import { hasRate, toBaseCents, type RateContext } from './money'
import type { Account, Category, Transaction, TxDirection } from './types'
import { formatDate, localISODate } from './dates'

/** Net effect of a transaction on its account balance, in cents. */
export function signedAmount(t: Transaction): number {
  return t.direction === 'in' ? t.amount : -t.amount
}

/**
 * Whether a transaction counts as income or spend. Transfer legs move money
 * between the user's own accounts, and balance adjustments correct for
 * activity that was never logged — neither is cash flow, and neither belongs
 * in a budget. Both still move the account balance.
 */
export function isFlow(t: Transaction): boolean {
  return !t.transferId && !t.adjustment
}

/** Current balance of an account: opening balance + all its transactions. */
export function accountBalance(
  account: Account,
  transactions: Transaction[],
): number {
  return transactions
    .filter((t) => t.accountId === account.id)
    .reduce((sum, t) => sum + signedAmount(t), account.openingBalance)
}

/**
 * The correction needed to make an account read `target` when it currently
 * reads `current` (both in the account's own currency, in cents). `null` means
 * the app already agrees with reality and nothing should be written.
 */
export function balanceCorrection(
  current: number,
  target: number,
): { amount: number; direction: TxDirection } | null {
  const difference = target - current
  if (difference === 0) return null
  return {
    amount: Math.abs(difference),
    direction: difference > 0 ? 'in' : 'out',
  }
}

/**
 * What the app is currently looking at. The app can be scoped to a single
 * account — Overview, Activity and Budgets then show only that account, in the
 * account's own currency, with no conversion at all since every transaction is
 * already stored in it — or to all accounts combined, where figures are
 * converted into the base currency.
 */
export interface Scope {
  /** null = all accounts combined. */
  accountId: string | null
  /** Currency every figure in this scope is expressed in. */
  currency: string
}

/** The combined "all accounts, base currency" scope. */
export function allScope(rates: RateContext): Scope {
  return { accountId: null, currency: rates.baseCurrency }
}

/** Scope for one account, or the combined scope when `account` is undefined. */
export function accountScope(
  account: Account | undefined,
  rates: RateContext,
): Scope {
  return account
    ? { accountId: account.id, currency: account.currency }
    : allScope(rates)
}

/** Whether a transaction belongs to the current scope. */
export function inScope(t: Transaction, scope: Scope): boolean {
  return scope.accountId === null || t.accountId === scope.accountId
}

/** Only the transactions the current scope covers. */
export function scopedTransactions(
  transactions: Transaction[],
  scope: Scope,
): Transaction[] {
  return scope.accountId === null
    ? transactions
    : transactions.filter((t) => t.accountId === scope.accountId)
}

/**
 * The monthly limit that applies to a category in this scope: the per-account
 * limit (in that account's currency) when scoped to one account, otherwise the
 * global limit in base currency. 0 = tracked but uncapped.
 */
export function categoryBudget(category: Category, scope: Scope): number {
  if (scope.accountId === null) return category.monthlyBudget
  return category.budgets?.[scope.accountId] ?? 0
}

/**
 * The write mirror of `categoryBudget`: a copy of `category` whose limit *for
 * this scope* is `cents`, leaving every other scope's limit untouched. Anything
 * that sets a budget must go through this, so the "which field?" decision lives
 * in one place.
 */
export function withCategoryBudget(
  category: Category,
  scope: Scope,
  cents: number,
): Category {
  const limit = Math.max(0, Math.round(cents))
  if (scope.accountId === null) return { ...category, monthlyBudget: limit }
  return {
    ...category,
    budgets: { ...category.budgets, [scope.accountId]: limit },
  }
}

export interface Totals {
  /** Net worth in the base currency (accounts converted via settings.rates). */
  netWorth: number
  byKind: Record<Account['kind'], number>
  /** Account currencies that lack an exchange rate (summed 1:1 as fallback). */
  missingRates: string[]
}

/** Net worth and per-kind totals across all non-archived accounts, in base currency. */
export function computeTotals(
  accounts: Account[],
  transactions: Transaction[],
  rates: RateContext,
): Totals {
  const byKind: Totals['byKind'] = { bank: 0, cash: 0, investment: 0 }
  const missing = new Set<string>()
  let netWorth = 0
  for (const account of accounts) {
    if (account.archived) continue
    if (!hasRate(account.currency, rates)) missing.add(account.currency)
    const balance = toBaseCents(
      accountBalance(account, transactions),
      account.currency,
      rates,
    )
    byKind[account.kind] += balance
    netWorth += balance
  }
  return { netWorth, byKind, missingRates: [...missing].sort() }
}

/** accountId → currency lookup for converting transaction amounts. */
export function currencyByAccount(accounts: Account[]): Map<string, string> {
  return new Map(accounts.map((a) => [a.id, a.currency]))
}

/**
 * Amount of a transaction expressed in the scope's currency. Inside a single
 * account that is simply the stored amount; across accounts it is converted
 * into the base currency.
 */
export function txScopedAmount(
  t: Transaction,
  scope: Scope,
  currencies: Map<string, string>,
  rates: RateContext,
): number {
  if (scope.accountId !== null) return t.amount
  const currency = currencies.get(t.accountId) ?? rates.baseCurrency
  return toBaseCents(t.amount, currency, rates)
}

export interface MonthlyFlow {
  month: string // YYYY-MM
  in: number
  out: number
}

/**
 * Sum money in/out per calendar month in the scope's currency, most recent
 * first. Transfer legs are skipped — moving money between own accounts is not
 * flow, not even when only one leg is in scope — and so are balance
 * adjustments.
 */
export function monthlyFlow(
  transactions: Transaction[],
  accounts: Account[],
  rates: RateContext,
  scope: Scope = allScope(rates),
): MonthlyFlow[] {
  const currencies = currencyByAccount(accounts)
  const map = new Map<string, MonthlyFlow>()
  for (const t of transactions) {
    if (!isFlow(t) || !inScope(t, scope)) continue
    const month = t.date.slice(0, 7)
    const entry = map.get(month) ?? { month, in: 0, out: 0 }
    const amount = txScopedAmount(t, scope, currencies, rates)
    if (t.direction === 'in') entry.in += amount
    else entry.out += amount
    map.set(month, entry)
  }
  return [...map.values()].sort((a, b) => b.month.localeCompare(a.month))
}

/** Current month as YYYY-MM (used by the calendar-based cash-flow views). */
export function currentMonth(now = new Date()): string {
  return localISODate(now).slice(0, 7)
}

function ymd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export interface Period {
  /** Inclusive start, YYYY-MM-DD. */
  start: string
  /** Exclusive end (next cycle's start), YYYY-MM-DD. */
  end: string
  /**
   * Whole days remaining in the cycle, including today. Zero or negative for a
   * cycle that has already ended (history).
   */
  daysLeft: number
  /** Human label, e.g. "1 Jun – 30 Jun". */
  label: string
  /**
   * Compact name for chart axes and history headings, e.g. "Aug". A cycle that
   * straddles two months is named after the one it mostly falls in, so a
   * 25 Jul – 24 Aug cycle reads as "Aug".
   */
  shortLabel: string
}

/**
 * The budget cycle `offset` cycles before the one containing `now`, starting on
 * day `monthStartDay` (1–28). `offset` 0 is the current cycle, 1 the previous
 * one, and so on. With day 1 a cycle is just the calendar month.
 */
export function periodAt(
  monthStartDay = 1,
  offset = 0,
  now = new Date(),
): Period {
  const day = Math.min(28, Math.max(1, Math.floor(monthStartDay)))
  const start = new Date(now.getFullYear(), now.getMonth(), day)
  if (now.getDate() < day) start.setMonth(start.getMonth() - 1)
  // Safe for any month: `day` is capped at 28, so this never overflows.
  start.setMonth(start.getMonth() - Math.round(offset))
  const end = new Date(start.getFullYear(), start.getMonth() + 1, day)
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const daysLeft = Math.round(
    (end.getTime() - startOfToday.getTime()) / 86_400_000,
  )
  const lastDay = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)
  // Two weeks in is always inside the cycle's "majority" month.
  const middle = new Date(start.getFullYear(), start.getMonth(), day + 14)
  const fmt = (d: Date) => formatDate(d, { day: 'numeric', month: 'short' })
  return {
    start: ymd(start),
    end: ymd(end),
    daysLeft,
    label: `${fmt(start)} – ${fmt(lastDay)}`,
    shortLabel: formatDate(middle, { month: 'short' }),
  }
}

/** The budget cycle containing `now`. */
export function currentPeriod(monthStartDay = 1, now = new Date()): Period {
  return periodAt(monthStartDay, 0, now)
}

export interface CategorySpend {
  category: Category
  budget: number // limit for this scope in cents (0 = no limit)
  spent: number // net outflow this period, in the scope's currency
  remaining: number // budget - spent (can be negative)
  over: boolean
}

/**
 * Net spend per category for a given budget period, in the scope's currency.
 * Outflows add to a category's spend; money **in** assigned to the category
 * (refunds, reimbursements, cash-back) subtracts from it, giving the budget
 * room back. Transfer legs and balance adjustments are ignored. Categories with a budget come first
 * (and over-budget ones float to the top), then uncapped categories by spend.
 * Categories are global, so every scope gets the same list back — only the
 * limits and the spend differ.
 */
export function categorySpend(
  categories: Category[],
  transactions: Transaction[],
  accounts: Account[],
  rates: RateContext,
  period: Period,
  scope: Scope = allScope(rates),
): CategorySpend[] {
  const currencies = currencyByAccount(accounts)
  const spentBy = new Map<string, number>()
  for (const t of transactions) {
    if (!t.categoryId || !isFlow(t) || !inScope(t, scope)) continue
    if (t.date < period.start || t.date >= period.end) continue
    const amount = txScopedAmount(t, scope, currencies, rates)
    const delta = t.direction === 'out' ? amount : -amount
    spentBy.set(t.categoryId, (spentBy.get(t.categoryId) ?? 0) + delta)
  }

  return categories
    .filter((c) => !c.archived)
    .map((category) => {
      const budget = categoryBudget(category, scope)
      const spent = spentBy.get(category.id) ?? 0
      return {
        category,
        budget,
        spent,
        remaining: budget - spent,
        over: budget > 0 && spent > budget,
      }
    })
    .sort((a, b) => {
      // Budgeted before unbudgeted; within budgeted, over-budget first.
      if ((a.budget > 0) !== (b.budget > 0)) return a.budget > 0 ? -1 : 1
      if (a.over !== b.over) return a.over ? -1 : 1
      return b.spent - a.spent
    })
}

export interface BudgetSummary {
  totalBudget: number
  totalSpent: number // spend within budgeted categories only
  remaining: number
  daysLeft: number
}

/** Roll-up of all budgeted categories for the period: the "left this month" card. */
export function budgetSummary(
  categories: Category[],
  transactions: Transaction[],
  accounts: Account[],
  rates: RateContext,
  period: Period,
  scope: Scope = allScope(rates),
): BudgetSummary {
  const rows = categorySpend(
    categories,
    transactions,
    accounts,
    rates,
    period,
    scope,
  )
  let totalBudget = 0
  let totalSpent = 0
  for (const r of rows) {
    if (r.budget <= 0) continue // uncapped categories don't count toward the cap
    totalBudget += r.budget
    totalSpent += r.spent
  }
  return {
    totalBudget,
    totalSpent,
    remaining: totalBudget - totalSpent,
    daysLeft: period.daysLeft,
  }
}

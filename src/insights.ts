import type { RateContext } from './money'
import {
  allScope,
  categoryBudget,
  currencyByAccount,
  inScope,
  isFlow,
  periodAt,
  txScopedAmount,
  type Period,
  type Scope,
} from './selectors'
import type { Account, Category, Transaction } from './types'

// History and tuning: everything the Trends tab and the month-in-review need.
// Pure derivations built on selectors.ts — nothing here touches React or the DB.
//
// One caveat runs through the whole module: the app stores only a category's
// *current* limit, never the limit it had back in March. So every comparison of
// a past cycle against a budget compares it against today's number. The UI says
// so; the maths cannot pretend otherwise.

/**
 * The last `count` budget cycles, oldest first, ending with the current
 * (still-running) one.
 */
export function recentPeriods(
  monthStartDay = 1,
  count = 6,
  now = new Date(),
): Period[] {
  const n = Math.max(1, Math.round(count))
  return Array.from({ length: n }, (_, i) =>
    periodAt(monthStartDay, n - 1 - i, now),
  )
}

/** Index of the period containing `date`, or -1. Periods are contiguous. */
function periodIndex(date: string, periods: Period[]): number {
  for (let i = 0; i < periods.length; i++) {
    if (date >= periods[i].start && date < periods[i].end) return i
  }
  return -1
}

export interface TrendPoint {
  period: Period
  /** Net outflow in the scope's currency: money out minus refunds in. */
  spent: number
  /** The cycle still running — its total is not yet comparable to the others. */
  partial: boolean
  /**
   * The cycle ended before this scope had any activity at all, so a zero here
   * means "nothing recorded", not "spent nothing". Excluded from averages.
   */
  blank: boolean
}

export interface CategoryTrend {
  category: Category
  /** Current limit for this scope, in its currency. 0 = tracked but uncapped. */
  budget: number
  /** One point per period, oldest first; the last one is the running cycle. */
  points: TrendPoint[]
  /** Mean spend across completed cycles that have data. 0 when there is none. */
  average: number
  /** How many cycles that average is based on — 0 or 1 means "not much yet". */
  sampleSize: number
  /** Largest spend among the plotted cycles. */
  peak: number
  /** Completed cycles that came in over the current limit (0 when uncapped). */
  timesOver: number
  /** Spend so far in the running cycle. */
  current: number
  /** Spend in the last completed cycle. */
  previous: number
  /** A limit derived from history — see `suggestBudget`. 0 without history. */
  suggested: number
  /**
   * Costs the same every cycle (rent, a subscription) — see `isFixedCost`.
   * Pace and headroom mean nothing for it: it is paid once, in full.
   */
  fixed: boolean
}

/**
 * A limit that history says would hold: the average plus 10% headroom, rounded
 * up to a readable step. Budgets people can actually keep are round numbers,
 * and a limit set at exactly the average is broken half the time by definition.
 * A fixed cost gets no headroom — rent of 950 every month needs a limit of
 * 950, not 1050.
 */
export function suggestBudget(average: number, fixed = false): number {
  if (average <= 0) return 0
  const units = (average * (fixed ? 1 : 1.1)) / 100
  const step =
    units < 20 ? 1 : units < 100 ? 5 : units < 500 ? 10 : units < 2000 ? 25 : 100
  return Math.ceil(units / step) * step * 100
}

/**
 * Whether a category costs the same every cycle: at least three completed
 * cycles, all within 5% of their average. A single missed or doubled payment
 * makes it variable again, which errs towards the ordinary treatment.
 */
export function isFixedCost(settled: TrendPoint[], average: number): boolean {
  if (settled.length < 3 || average <= 0) return false
  const spends = settled.map((p) => p.spent)
  return Math.max(...spends) - Math.min(...spends) <= average * 0.05
}

/** Earliest date carrying in-scope cash flow, or '' when there is none. */
function firstActivity(transactions: Transaction[], scope: Scope): string {
  let first = ''
  for (const t of transactions) {
    if (!isFlow(t) || !inScope(t, scope)) continue
    if (!first || t.date < first) first = t.date
  }
  return first
}

/**
 * Per-category spend across several cycles, with the stats the Trends tab
 * draws: average, peak, how often the limit was broken, and a suggested limit.
 * Budgeted categories come first, then the rest by how much they average.
 */
export function categoryTrends(
  categories: Category[],
  transactions: Transaction[],
  accounts: Account[],
  rates: RateContext,
  periods: Period[],
  scope: Scope = allScope(rates),
): CategoryTrend[] {
  const currencies = currencyByAccount(accounts)
  const windowStart = periods[0].start
  const windowEnd = periods[periods.length - 1].end
  const first = firstActivity(transactions, scope)

  // categoryId → spend per period index.
  const byCategory = new Map<string, number[]>()
  for (const t of transactions) {
    if (!t.categoryId || !isFlow(t) || !inScope(t, scope)) continue
    if (t.date < windowStart || t.date >= windowEnd) continue
    const i = periodIndex(t.date, periods)
    if (i < 0) continue
    let row = byCategory.get(t.categoryId)
    if (!row) {
      row = new Array<number>(periods.length).fill(0)
      byCategory.set(t.categoryId, row)
    }
    const amount = txScopedAmount(t, scope, currencies, rates)
    // Money in assigned to a category is a refund: it gives budget room back.
    row[i] += t.direction === 'out' ? amount : -amount
  }

  const lastIndex = periods.length - 1
  return categories
    .filter((c) => !c.archived)
    .map((category) => {
      const spends =
        byCategory.get(category.id) ?? new Array<number>(periods.length).fill(0)
      const budget = categoryBudget(category, scope)
      const points: TrendPoint[] = periods.map((period, i) => ({
        period,
        spent: spends[i],
        partial: i === lastIndex,
        // Nothing recorded in scope before this cycle ended: no data, not zero.
        blank: !first || period.end <= first,
      }))

      const settled = points.filter((p) => !p.partial && !p.blank)
      const total = settled.reduce((sum, p) => sum + p.spent, 0)
      const average = settled.length ? Math.round(total / settled.length) : 0
      const fixed = isFixedCost(settled, average)
      return {
        category,
        budget,
        points,
        average,
        sampleSize: settled.length,
        peak: points.reduce((max, p) => Math.max(max, p.spent), 0),
        timesOver:
          budget > 0 ? settled.filter((p) => p.spent > budget).length : 0,
        current: points[lastIndex]?.spent ?? 0,
        previous: settled.length ? settled[settled.length - 1].spent : 0,
        suggested: suggestBudget(average, fixed),
        fixed,
      }
    })
    .sort((a, b) => {
      if ((a.budget > 0) !== (b.budget > 0)) return a.budget > 0 ? -1 : 1
      return b.average - a.average
    })
}

/** Whole days from `start` up to (not including) `end`. */
function daysBetween(start: string, end: string): number {
  return Math.round(
    (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) /
      86_400_000,
  )
}

export interface Pace {
  /** What an average cycle would have cost by this point in it. */
  expected: number
  /** Spend so far minus that — positive means running hot. */
  delta: number
}

/**
 * How the running cycle compares with a usual one *at this point in the cycle*.
 *
 * The pro-rating is the whole point: measuring a half-finished cycle against a
 * whole-cycle average would report every category as comfortably under until
 * the very last day, which is worse than saying nothing at all. Returns null
 * when there is no history to compare against, when the cycle is too young
 * for the comparison to mean anything, or for a fixed cost: rent paid on the
 * 2nd is not "ahead of pace", it is simply paid.
 */
export function cyclePace(trend: CategoryTrend): Pace | null {
  const point = trend.points[trend.points.length - 1]
  if (!point?.partial || trend.sampleSize === 0 || trend.average <= 0) {
    return null
  }
  if (trend.fixed) return null
  const total = daysBetween(point.period.start, point.period.end)
  if (total <= 0) return null
  // daysLeft counts today, so a cycle on its opening day has one day elapsed.
  const elapsed = Math.min(total, Math.max(0, total - point.period.daysLeft + 1))
  // The first few days are noise: one big shop makes any category look wild.
  if (elapsed < 3) return null
  const expected = Math.round(trend.average * (elapsed / total))
  return { expected, delta: point.spent - expected }
}

export interface TotalsTrend {
  points: TrendPoint[]
  /** Today's combined limit across budgeted categories. */
  limit: number
  average: number
  sampleSize: number
}

/**
 * The roll-up the Trends tab leads with: spend inside budgeted categories per
 * cycle, against the combined limit. Uncapped and uncategorized spending is
 * deliberately left out — it is not under a budget, so charting it against one
 * would misstate how the cycle went.
 */
export function budgetedTotals(
  trends: CategoryTrend[],
  periods: Period[],
): TotalsTrend {
  const lastIndex = periods.length - 1
  const points: TrendPoint[] = periods.map((period, i) => ({
    period,
    spent: 0,
    partial: i === lastIndex,
    blank: true,
  }))
  let limit = 0
  for (const trend of trends) {
    if (trend.budget <= 0) continue
    limit += trend.budget
    trend.points.forEach((p, i) => {
      points[i].spent += p.spent
      if (!p.blank) points[i].blank = false
    })
  }
  const settled = points.filter((p) => !p.partial && !p.blank)
  const average = settled.length
    ? Math.round(settled.reduce((sum, p) => sum + p.spent, 0) / settled.length)
    : 0
  return { points, limit, average, sampleSize: settled.length }
}

export interface ReviewRow {
  category: Category
  budget: number
  spent: number
  /** budget − spent: positive means the cycle came in under the limit. */
  remaining: number
  over: boolean
}

export interface PeriodReview {
  period: Period
  /** Budgeted categories only, worst overrun first. */
  rows: ReviewRow[]
  totalBudget: number
  totalSpent: number
  /** Left unspent across budgeted categories; negative when the total blew out. */
  surplus: number
  /** Spend inside categories that carry no limit. */
  uncappedSpent: number
  /** Spend with no category at all. */
  uncategorizedSpent: number
  /** Nothing at all was recorded in the cycle — there is nothing to review. */
  empty: boolean
}

/**
 * How one completed cycle went, against today's limits. This is what the
 * month-in-review reads: the headline (under or over), the per-category
 * breakdown, and the spending that sat outside the budget entirely.
 */
export function reviewPeriod(
  categories: Category[],
  transactions: Transaction[],
  accounts: Account[],
  rates: RateContext,
  period: Period,
  scope: Scope = allScope(rates),
): PeriodReview {
  const currencies = currencyByAccount(accounts)
  const spentBy = new Map<string, number>()
  let uncategorizedSpent = 0
  let touched = false

  for (const t of transactions) {
    if (!isFlow(t) || !inScope(t, scope)) continue
    if (t.date < period.start || t.date >= period.end) continue
    touched = true
    const amount = txScopedAmount(t, scope, currencies, rates)
    const delta = t.direction === 'out' ? amount : -amount
    if (t.categoryId) {
      spentBy.set(t.categoryId, (spentBy.get(t.categoryId) ?? 0) + delta)
    } else if (t.direction === 'out') {
      uncategorizedSpent += amount
    }
  }

  const rows: ReviewRow[] = []
  let totalBudget = 0
  let totalSpent = 0
  let uncappedSpent = 0
  for (const category of categories) {
    if (category.archived) continue
    const budget = categoryBudget(category, scope)
    const spent = spentBy.get(category.id) ?? 0
    if (budget <= 0) {
      uncappedSpent += Math.max(0, spent)
      continue
    }
    totalBudget += budget
    totalSpent += spent
    rows.push({
      category,
      budget,
      spent,
      remaining: budget - spent,
      over: spent > budget,
    })
  }
  // Worst overrun first, so the eye lands on what needs a decision rather than
  // on the categories that behaved.
  rows.sort((a, b) => a.remaining - b.remaining)

  return {
    period,
    rows,
    totalBudget,
    totalSpent,
    surplus: totalBudget - totalSpent,
    uncappedSpent,
    uncategorizedSpent,
    empty: !touched,
  }
}

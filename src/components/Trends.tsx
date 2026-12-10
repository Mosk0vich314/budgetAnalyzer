import { useMemo, useState } from 'react'
import { useStore } from '../store'
import {
  budgetedTotals,
  categoryTrends,
  cyclePace,
  recentPeriods,
  reviewPeriod,
} from '../insights'
import { periodAt } from '../selectors'
import { formatCents } from '../money'
import { TrendChart } from './TrendChart'
import { MonthReviewSheet } from './MonthReview'
import { BudgetTunerSheet } from './BudgetTuner'
import { SparkIcon } from './icons'
import { tileClass } from './ui'
import type { CategoryTrend } from '../insights'

// Trends: what each budget category has actually cost over the last few
// cycles, against the limit set for it — plus the two ways to act on that,
// the month-in-review and the history-based tuner.
//
// Everything here is scoped like Overview/Activity/Budgets: one account in its
// own currency, or all of them converted into the base currency.

const RANGES = [3, 6, 12] as const

/**
 * How the running cycle is going, in words. The comparison is against what an
 * average cycle costs *by this day* — see `cyclePace` — so it says something
 * real rather than "under budget" every day until the last.
 */
function paceNote(trend: CategoryTrend, currency: string): string | null {
  if (trend.fixed) {
    if (!trend.points[trend.points.length - 1]?.partial) return null
    const usual = formatCents(trend.average, currency)
    if (trend.current <= 0) return `Fixed cost, usually ${usual}: not paid yet this cycle.`
    if (trend.current >= trend.average * 0.95) {
      return `Fixed cost, usually ${usual}: paid for this cycle.`
    }
    return `Fixed cost, usually ${usual}: ${formatCents(trend.current, currency)} paid so far this cycle.`
  }
  const pace = cyclePace(trend)
  if (!pace) return null
  if (pace.expected <= 0) return null
  if (Math.abs(pace.delta) / pace.expected < 0.12) {
    return 'Tracking about where it usually is by now.'
  }
  return pace.delta > 0
    ? `${formatCents(pace.delta, currency)} ahead of the usual pace for this point in the cycle.`
    : `${formatCents(-pace.delta, currency)} behind the usual pace for this point in the cycle.`
}

export function Trends() {
  const { accounts, categories, transactions, settings, activeAccount, scope } =
    useStore()
  const [months, setMonths] = useState<(typeof RANGES)[number]>(6)
  const [reviewing, setReviewing] = useState(false)
  const [tuning, setTuning] = useState(false)

  const currency = scope.currency
  const periods = useMemo(
    () => recentPeriods(settings.monthStartDay, months),
    [settings.monthStartDay, months],
  )
  const trends = useMemo(
    () =>
      categoryTrends(
        categories,
        transactions,
        accounts,
        settings,
        periods,
        scope,
      ),
    [categories, transactions, accounts, settings, periods, scope],
  )
  const totals = useMemo(() => budgetedTotals(trends, periods), [trends, periods])
  // A category with no limit and nothing spent has no trend to show — an empty
  // chart under a zero average is noise. Nor does one that only ever receives
  // money (salary): this tab charts spending. Budgets still lists both.
  const shown = trends.filter(
    (t) => t.budget > 0 || t.peak > 0 || t.average > 0,
  )

  // The review always looks at the last *completed* cycle, whatever range the
  // charts are showing.
  const lastCycle = periodAt(settings.monthStartDay, 1)
  const lastReview = useMemo(
    () =>
      reviewPeriod(
        categories,
        transactions,
        accounts,
        settings,
        lastCycle,
        scope,
      ),
    [categories, transactions, accounts, settings, lastCycle, scope],
  )
  const unreviewed =
    !lastReview.empty && settings.lastReviewedPeriod !== lastCycle.start

  const hasHistory = trends.some((t) => t.sampleSize > 0)

  return (
    <section>
      <header className="section-head" style={{ marginTop: 4 }}>
        <h1>Trends</h1>
        <div className="range-switch">
          {RANGES.map((n) => (
            <button
              key={n}
              className={n === months ? 'range active' : 'range'}
              onClick={() => setMonths(n)}
            >
              {n}m
            </button>
          ))}
        </div>
      </header>

      <p className="muted small scope-note">
        {activeAccount
          ? `Spending on ${activeAccount.name}, in ${currency}.`
          : `Spending across every account, converted to ${currency}.`}{' '}
        Limits shown are today's — the app keeps one limit per category, so past
        cycles are measured against the number set now.
      </p>

      {/* The review of the last completed cycle: the thing to act on first. */}
      {!lastReview.empty && (
        <button
          className={unreviewed ? 'review-bar fresh' : 'review-bar'}
          onClick={() => setReviewing(true)}
        >
          <span className="review-bar-icon">
            <SparkIcon size={19} />
          </span>
          <div className="row-body">
            <span className="row-title">{lastCycle.shortLabel} in review</span>
            <span className="row-meta">
              {lastReview.totalBudget === 0
                ? 'No limits were set for this cycle'
                : lastReview.surplus >= 0
                  ? `${formatCents(lastReview.surplus, currency)} under budget`
                  : `${formatCents(-lastReview.surplus, currency)} over budget`}
            </span>
          </div>
          <span className="review-bar-cta">
            {unreviewed ? 'Review ›' : 'Open ›'}
          </span>
        </button>
      )}

      {!hasHistory && (
        <div className="empty" style={{ marginTop: 14 }}>
          No spending recorded yet in this scope. Log a few transactions under
          Activity and the charts will fill in as the cycles go by.
        </div>
      )}

      {totals.limit > 0 && (
        <article className="trend-card lead">
          <header className="trend-card-head">
            <div className="row-body">
              <span className="row-title">All budgeted categories</span>
              <span className="row-meta">
                {totals.sampleSize > 0
                  ? `Averaging ${formatCents(totals.average, currency)} a cycle`
                  : 'Not enough completed cycles yet'}
              </span>
            </div>
          </header>
          <TrendChart
            points={totals.points}
            limit={totals.limit}
            average={totals.average}
            currency={currency}
          />
        </article>
      )}

      {hasHistory && (
        <button className="tune-cta" onClick={() => setTuning(true)}>
          Tune limits from these averages
        </button>
      )}

      {shown.length > 0 && (
        <>
          <div className="section-head">
            <h2>By category</h2>
          </div>
          <div className="trend-cards">
            {shown.map((trend) => {
              const note = paceNote(trend, currency)
              return (
                <article key={trend.category.id} className="trend-card">
                  <header className="trend-card-head">
                    <span className={tileClass(trend.category.color)}>
                      <span className="emoji">{trend.category.emoji}</span>
                    </span>
                    <div className="row-body">
                      <span className="row-title">{trend.category.name}</span>
                      <span className="row-meta">
                        {trend.sampleSize > 0
                          ? `Avg ${formatCents(trend.average, currency)} over ${
                              trend.sampleSize
                            } ${trend.sampleSize === 1 ? 'cycle' : 'cycles'}`
                          : 'No completed cycles yet'}
                      </span>
                    </div>
                    {trend.budget > 0 ? (
                      <span className="row-value value-stack">
                        <span className="value-caption">Limit</span>
                        {formatCents(trend.budget, currency)}
                      </span>
                    ) : (
                      <span className="row-value muted">No limit</span>
                    )}
                  </header>

                  <TrendChart
                    points={trend.points}
                    limit={trend.budget}
                    average={trend.average}
                    currency={currency}
                  />

                  <footer className="trend-foot">
                    {trend.budget > 0 && trend.timesOver > 0 && (
                      <span className="trend-flag over">
                        Over the limit in {trend.timesOver} of{' '}
                        {trend.sampleSize}{' '}
                        {trend.sampleSize === 1 ? 'cycle' : 'cycles'}
                      </span>
                    )}
                    {note && <span className="trend-note">{note}</span>}
                  </footer>
                </article>
              )
            })}
          </div>
        </>
      )}

      {reviewing && (
        <MonthReviewSheet
          onClose={() => setReviewing(false)}
          onTune={() => {
            setReviewing(false)
            setTuning(true)
          }}
        />
      )}

      {tuning && (
        <BudgetTunerSheet
          trends={trends}
          currency={currency}
          onClose={() => setTuning(false)}
        />
      )}
    </section>
  )
}

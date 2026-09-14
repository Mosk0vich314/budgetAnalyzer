import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { reviewPeriod, type PeriodReview } from '../insights'
import { periodAt, withCategoryBudget, type Period } from '../selectors'
import { formatCents } from '../money'
import { tileClass } from './ui'
import { CheckIcon, MinusIcon, PlusIcon } from './icons'
import type { Category } from '../types'

// The month-in-review: how the last completed budget cycle actually went, and
// the one decision that follows from it — what to do with what was left over.
//
// The honest bit, stated in the sheet itself: this app stores a category's
// current limit and nothing else, so "adding budget" raises the recurring
// monthly limit from now on. There is no per-cycle top-up to give, and
// pretending otherwise would quietly drift the app away from its own data.

/** A readable step for the +/− buttons, scaled to the surplus being shared. */
function stepFor(surplus: number): number {
  const units = surplus / 100
  if (units >= 500) return 5000
  if (units >= 200) return 2000
  if (units >= 50) return 1000
  if (units >= 20) return 500
  return 100
}

export function MonthReviewSheet({
  period,
  onClose,
  onTune,
}: {
  /** Defaults to the last completed cycle. */
  period?: Period
  onClose: () => void
  /** Hand off to the history-based tuner (the deeper fix for a bad limit). */
  onTune?: () => void
}) {
  const {
    accounts,
    categories,
    transactions,
    settings,
    activeAccount,
    scope,
    saveCategories,
    saveSettings,
  } = useStore()

  const cycle = period ?? periodAt(settings.monthStartDay, 1)
  const currency = scope.currency
  const review = useMemo(
    () =>
      reviewPeriod(
        categories,
        transactions,
        accounts,
        settings,
        cycle,
        scope,
      ),
    [categories, transactions, accounts, settings, cycle, scope],
  )

  // categoryId → cents to add to that category's recurring limit.
  const [added, setAdded] = useState<Record<string, number>>({})
  const [sharing, setSharing] = useState(false)
  const [saving, setSaving] = useState(false)

  const assigned = Object.values(added).reduce((sum, n) => sum + n, 0)
  const step = stepFor(Math.max(review.surplus, 1000))
  const unassigned = review.surplus - assigned
  const changed = Object.entries(added).filter(([, n]) => n > 0)

  function bump(id: string, delta: number) {
    setAdded((prev) => {
      const next = Math.max(0, (prev[id] ?? 0) + delta)
      return { ...prev, [id]: next }
    })
  }

  async function markReviewed() {
    await saveSettings({ ...settings, lastReviewedPeriod: cycle.start })
    onClose()
  }

  async function apply() {
    setSaving(true)
    const byId = new Map(categories.map((c) => [c.id, c]))
    const updates: Category[] = []
    for (const [id, extra] of changed) {
      const category = byId.get(id)
      if (!category) continue
      const row = review.rows.find((r) => r.category.id === id)
      if (!row) continue
      updates.push(withCategoryBudget(category, scope, row.budget + extra))
    }
    if (updates.length > 0) await saveCategories(updates)
    await saveSettings({ ...settings, lastReviewedPeriod: cycle.start })
    onClose()
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet tall" onClick={(e) => e.stopPropagation()}>
        <header className="review-head">
          <h2>{cycle.shortLabel} in review</h2>
          <span className="muted small">
            {cycle.label}
            {activeAccount ? ` · ${activeAccount.name}` : ' · All accounts'}
          </span>
        </header>

        {review.empty ? (
          <div className="empty">
            Nothing was recorded between {cycle.label}. Once a full cycle has
            some activity there will be something to review here.
          </div>
        ) : review.totalBudget === 0 ? (
          <div className="empty">
            No category had a limit during this cycle, so there is nothing to
            measure it against. Set a few limits under Budgets and the next
            review will have something to say.
          </div>
        ) : (
          <>
            <Verdict review={review} currency={currency} />

            <ul className="review-list">
              {review.rows.map((row) => (
                <li key={row.category.id} className="review-row">
                  <span className={tileClass(row.category.color)}>
                    <span className="emoji">{row.category.emoji}</span>
                  </span>
                  <div className="row-body">
                    <span className="row-title">{row.category.name}</span>
                    <span className="row-meta">
                      {formatCents(row.spent, currency)} of{' '}
                      {formatCents(row.budget, currency)}
                    </span>
                  </div>
                  <span
                    className={
                      row.over ? 'row-value amount-out' : 'row-value amount-in'
                    }
                  >
                    {row.over
                      ? `${formatCents(-row.remaining, currency)} over`
                      : `${formatCents(row.remaining, currency)} left`}
                  </span>
                </li>
              ))}
            </ul>

            {(review.uncappedSpent > 0 || review.uncategorizedSpent > 0) && (
              <p className="muted small" style={{ margin: 0, lineHeight: 1.5 }}>
                Outside the budget this cycle:{' '}
                {formatCents(
                  review.uncappedSpent + review.uncategorizedSpent,
                  currency,
                )}{' '}
                — {formatCents(review.uncappedSpent, currency)} in categories
                with no limit,{' '}
                {formatCents(review.uncategorizedSpent, currency)} not
                categorised. None of it counts toward the figures above.
              </p>
            )}

            {review.surplus > 0 && !sharing && (
              <button className="primary" onClick={() => setSharing(true)}>
                Put the {formatCents(review.surplus, currency)} to work
              </button>
            )}

            {review.surplus > 0 && sharing && (
              <section className="share-block">
                <div className="share-head">
                  <h3>Raise a limit</h3>
                  <span
                    className={
                      unassigned < 0 ? 'share-chip over' : 'share-chip'
                    }
                  >
                    {unassigned >= 0
                      ? `${formatCents(unassigned, currency)} unassigned`
                      : `${formatCents(-unassigned, currency)} past the surplus`}
                  </span>
                </div>
                <p className="muted small" style={{ margin: 0, lineHeight: 1.5 }}>
                  This changes the monthly limit from now on, not just for the
                  next cycle — the app keeps one limit per category, not a
                  per-month allowance. Raise the ones that felt too tight.
                </p>
                <ul className="share-list">
                  {review.rows.map((row) => {
                    const extra = added[row.category.id] ?? 0
                    return (
                      <li key={row.category.id} className="share-row">
                        <span className="share-name">
                          <span className="emoji">{row.category.emoji}</span>
                          {row.category.name}
                        </span>
                        <div className="stepper">
                          <button
                            type="button"
                            onClick={() => bump(row.category.id, -step)}
                            disabled={extra === 0}
                            aria-label={`Less budget for ${row.category.name}`}
                          >
                            <MinusIcon size={15} />
                          </button>
                          <span className="stepper-value">
                            {extra > 0 ? `+${formatCents(extra, currency)}` : '—'}
                          </span>
                          <button
                            type="button"
                            onClick={() => bump(row.category.id, step)}
                            aria-label={`More budget for ${row.category.name}`}
                          >
                            <PlusIcon size={15} />
                          </button>
                        </div>
                        <span className="share-new">
                          {extra > 0
                            ? formatCents(row.budget + extra, currency)
                            : formatCents(row.budget, currency)}
                        </span>
                      </li>
                    )
                  })}
                </ul>
                {onTune && (
                  <button className="link-btn share-link" onClick={onTune}>
                    Or set limits from your actual averages →
                  </button>
                )}
              </section>
            )}

            {review.surplus <= 0 && onTune && (
              <button className="primary" onClick={onTune}>
                Tune these limits from history
              </button>
            )}
          </>
        )}

        <div className="sheet-actions">
          <button onClick={onClose}>Close</button>
          {changed.length > 0 ? (
            <button className="primary" disabled={saving} onClick={apply}>
              <CheckIcon size={16} /> Raise {changed.length}{' '}
              {changed.length === 1 ? 'limit' : 'limits'}
            </button>
          ) : (
            <button className="primary" onClick={markReviewed}>
              <CheckIcon size={16} /> Done
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function Verdict({
  review,
  currency,
}: {
  review: PeriodReview
  currency: string
}) {
  const under = review.surplus >= 0
  return (
    <div className={under ? 'verdict under' : 'verdict over'}>
      <span className="verdict-label">
        {under ? 'Came in under budget by' : 'Went over budget by'}
      </span>
      <p className="verdict-amount">
        {formatCents(Math.abs(review.surplus), currency)}
      </p>
      <div className="verdict-foot">
        <span>{formatCents(review.totalSpent, currency)} spent</span>
        <span>of {formatCents(review.totalBudget, currency)} budgeted</span>
      </div>
    </div>
  )
}

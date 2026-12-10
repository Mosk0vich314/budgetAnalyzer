import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { withCategoryBudget } from '../selectors'
import { formatCents } from '../money'
import { CheckIcon } from './icons'
import { tileClass } from './ui'
import type { CategoryTrend } from '../insights'
import { Sheet } from './Sheet'
import type { Category } from '../types'

// Set limits from what actually happened, rather than from what you meant to
// spend. Each row offers one number — `CategoryTrend.suggested`, the average
// plus 10% headroom (none for a cost that is the same every cycle), rounded —
// and the user picks which ones to take.
//
// Two rules keep this from being a random-number generator:
// - A category with no completed cycles of history gets no suggestion at all.
//   One cycle is shown but flagged, because a single month is an anecdote.
// - Nothing is applied silently. Rows start unticked and the button says how
//   many limits will change.

interface Row {
  trend: CategoryTrend
  /** True when the category has no limit yet, so this would set the first one. */
  isNew: boolean
}

export function BudgetTunerSheet({
  trends,
  currency,
  onClose,
}: {
  trends: CategoryTrend[]
  currency: string
  onClose: () => void
}) {
  const { categories, scope, activeAccount, saveCategories } = useStore()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  // Only offer a row where history actually has something to say and the
  // suggestion differs from the limit already set.
  const rows = useMemo<Row[]>(
    () =>
      trends
        .filter((t) => t.sampleSize > 0 && t.suggested > 0 && t.suggested !== t.budget)
        .map((trend) => ({ trend, isNew: trend.budget <= 0 })),
    [trends],
  )

  function toggle(id: string) {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function apply() {
    setSaving(true)
    const byId = new Map(categories.map((c) => [c.id, c]))
    const updates: Category[] = []
    for (const { trend } of rows) {
      if (!picked.has(trend.category.id)) continue
      const category = byId.get(trend.category.id)
      if (category) {
        updates.push(withCategoryBudget(category, scope, trend.suggested))
      }
    }
    if (updates.length > 0) await saveCategories(updates)
    onClose()
  }

  return (
    <Sheet onClose={onClose} tall>
      <header className="review-head">
        <h2>Tune limits from history</h2>
        <span className="muted small">
          Each suggestion is your average plus 10% headroom, rounded. Costs that
          are the same every cycle get no headroom
          {activeAccount ? ` · ${activeAccount.name}` : ' · All accounts'}
        </span>
      </header>

      {rows.length === 0 ? (
        <div className="empty">
          Nothing to suggest yet. Suggestions need at least one completed
          budget cycle of spending in a category — come back after a full
          cycle, or when your limits have drifted away from what you spend.
        </div>
      ) : (
        <ul className="tune-list">
          {rows.map(({ trend, isNew }) => {
            const id = trend.category.id
            const on = picked.has(id)
            const up = trend.suggested > trend.budget
            return (
              <li key={id}>
                <button type="button" className={on ? 'tune-row picked' : 'tune-row'} onClick={() => toggle(id)} aria-pressed={on}>
                  <span className={tileClass(trend.category.color)}>
                    <span className="emoji">{trend.category.emoji}</span>
                  </span>
                  <span className="row-body">
                    <span className="row-title">{trend.category.name}</span>
                    <span className="row-meta">
                      {isNew
                        ? 'No limit set'
                        : `Now ${formatCents(trend.budget, currency)}`}
                      {' · avg '}
                      {formatCents(trend.average, currency)} over{' '}
                      {trend.sampleSize}{' '}
                      {trend.sampleSize === 1 ? 'cycle' : 'cycles'}
                      {trend.sampleSize === 1 ? ' (thin evidence)' : ''}
                      {trend.fixed ? ' · same every cycle' : ''}
                    </span>
                  </span>
                  <span className="tune-target">
                    {/* Direction in words: red would read as "over budget". */}
                    <span className="value-stack">
                      <span className="value-caption">
                        {isNew ? 'Set to' : up ? 'Raise to' : 'Lower to'}
                      </span>
                      {formatCents(trend.suggested, currency)}
                    </span>
                    <span className="tune-check" aria-hidden="true">
                      {on ? <CheckIcon size={14} /> : null}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <p className="muted small" style={{ margin: 0, lineHeight: 1.5 }}>
        Limits apply to every cycle from now on
        {activeAccount
          ? `, on ${activeAccount.name} only — other accounts keep theirs.`
          : ', across all accounts combined.'}
      </p>

      <div className="sheet-actions">
        <button onClick={onClose}>Cancel</button>
        <button
          className="primary"
          disabled={picked.size === 0 || saving}
          onClick={apply}
        >
          <CheckIcon size={16} />{' '}
          {picked.size === 0
            ? 'Apply'
            : `Apply ${picked.size} ${picked.size === 1 ? 'limit' : 'limits'}`}
        </button>
      </div>
    </Sheet>
  )
}

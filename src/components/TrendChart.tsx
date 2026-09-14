import { useState } from 'react'
import { formatCents } from '../money'
import type { TrendPoint } from '../insights'

// A small column chart: one bar per budget cycle, with the limit and the
// average drawn across it as labelled reference lines.
//
// Built from positioned elements rather than SVG on purpose. The cards are
// fluid-width on a phone, and a stretched SVG viewBox would squash the bars and
// their corner radii along with it; percentage heights inside a flex row stay
// honest at any width and keep the rules a crisp 2px.
//
// Design notes, so later edits keep it readable:
// - One series, one fill. Identity comes from the category tile beside the
//   chart, never from the bar colour — the app's four tile colours are far too
//   close to be told apart as data.
// - The only second fill is the over-budget state, and that pair was checked
//   for colour-blind separation. It never carries meaning alone: the caption
//   under the chart says how many cycles went over.
// - Reference lines are labelled below the plot, so there is no legend to
//   match up by colour.
// - Every value is reachable without hovering: the readout above the chart
//   starts on the newest cycle and follows whichever bar you tap.

export interface TrendChartProps {
  points: TrendPoint[]
  /** Current limit, drawn as a dashed reference line. 0 hides it. */
  limit: number
  /** Mean across completed cycles, drawn as a solid rule. 0 hides it. */
  average: number
  currency: string
}

export function TrendChart({
  points,
  limit,
  average,
  currency,
}: TrendChartProps) {
  // The newest cycle is the one you care about, so start the readout there.
  const [picked, setPicked] = useState<number | null>(null)
  const selected = Math.min(picked ?? points.length - 1, points.length - 1)

  const lowest = points.reduce((min, p) => Math.min(min, p.spent), 0)
  const highest = points.reduce((max, p) => Math.max(max, p.spent), 0)
  // Headroom so a bar never touches the top, and the limit is always in frame —
  // a limit line drawn off-canvas is worse than no limit line at all.
  const top = Math.max(highest, limit, average, 1) * 1.18
  const bottom = Math.min(0, lowest) * 1.15
  const span = top - bottom || 1
  /** Height above the plot's floor, as a percentage. */
  const at = (value: number) => ((value - bottom) / span) * 100
  const zero = at(0)

  const point = points[selected]

  return (
    <div className="trend-chart">
      <div className="trend-readout">
        <span className="trend-readout-period">
          {point.period.label}
          {point.partial ? ' · so far' : ''}
        </span>
        <span className="trend-readout-value">
          {point.blank && !point.partial
            ? 'No data'
            : formatCents(point.spent, currency)}
        </span>
      </div>

      <div className="trend-plot">
        {/* Baseline: a solid hairline. Dashing it would read as a threshold. */}
        <span className="trend-zero" style={{ bottom: `${zero}%` }} />

        {average > 0 && (
          <span className="trend-average" style={{ bottom: `${at(average)}%` }} />
        )}
        {limit > 0 && (
          <span className="trend-limit" style={{ bottom: `${at(limit)}%` }} />
        )}

        <div className="trend-cols">
          {points.map((p, i) => {
            const height = Math.abs(at(p.spent) - zero)
            const negative = p.spent < 0
            const empty = p.blank && !p.partial
            const className = [
              'trend-bar',
              limit > 0 && p.spent > limit ? 'over' : '',
              p.partial ? 'partial' : '',
              negative ? 'negative' : '',
              i === selected ? 'picked' : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <button
                key={p.period.start}
                type="button"
                className="trend-col"
                onClick={() => setPicked(i)}
                aria-pressed={i === selected}
                aria-label={`${p.period.label}: ${
                  empty ? 'no data' : formatCents(p.spent, currency)
                }`}
              >
                {!empty && Math.abs(p.spent) > 0 && (
                  <span
                    className={className}
                    style={{
                      bottom: negative ? `${at(p.spent)}%` : `${zero}%`,
                      height: `${Math.max(height, 1.5)}%`,
                    }}
                  />
                )}
                <span className={i === selected ? 'trend-tick picked' : 'trend-tick'}>
                  {p.period.shortLabel}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {(limit > 0 || average > 0) && (
        <div className="trend-keys">
          {limit > 0 && (
            <span className="trend-key">
              <span className="key-mark limit" />
              Limit {formatCents(limit, currency)}
            </span>
          )}
          {average > 0 && (
            <span className="trend-key">
              <span className="key-mark average" />
              Avg {formatCents(average, currency)}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

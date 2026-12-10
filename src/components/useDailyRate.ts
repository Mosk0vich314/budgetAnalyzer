import { useEffect, useState } from 'react'
import { fetchDailyRate, RateLookupError } from '../rates'
import type { DailyRate } from '../rates'

export type RateState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; rate: DailyRate }
  | { status: 'failed'; reason: 'offline' | 'unsupported' }

/**
 * The ECB rate from `from` to `to` on `day`, looked up whenever any of them
 * changes while `enabled`. Stale answers (the user changed the date or
 * currency meanwhile) are dropped.
 */
export function useDailyRate(
  from: string,
  to: string,
  day: string,
  enabled: boolean,
): RateState {
  const [state, setState] = useState<RateState>({ status: 'idle' })

  useEffect(() => {
    if (!enabled || from === to || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      setState({ status: 'idle' })
      return
    }
    let current = true
    setState({ status: 'loading' })
    fetchDailyRate(from, to, day).then(
      (rate) => {
        if (current) setState({ status: 'ready', rate })
      },
      (err: unknown) => {
        if (!current) return
        setState({
          status: 'failed',
          reason: err instanceof RateLookupError ? err.reason : 'offline',
        })
      },
    )
    return () => {
      current = false
    }
  }, [from, to, day, enabled])

  return state
}

/** Convert positive cents at a looked-up rate, or null when there is none. */
export function atRate(cents: number, state: RateState): number | null {
  return state.status === 'ready' ? Math.round(cents * state.rate.rate) : null
}

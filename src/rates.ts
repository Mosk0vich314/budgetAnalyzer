// Exchange-rate helpers, two kinds:
//
// - AppSettings.rates ("1 unit of X = rates[X] units of baseCurrency") value
//   whole accounts in the combined view. Edited in Settings, refreshed from
//   the ECB only when the user taps "Get latest rates".
// - fetchDailyRate converts one transaction typed in another currency, at the
//   ECB rate for that transaction's date. The transaction form calls it on its
//   own as soon as a foreign currency is picked — the one place the app goes
//   online unprompted. Results are cached on the device (localStorage, not
//   IndexedDB: the cache is disposable, the stored transaction amount is the
//   record), so entry keeps working offline for pairs seen before.
//
// Both use Frankfurter, a free, keyless mirror of the ECB reference rates
// (about 30 currencies, published once per working day around 16:00 CET).

/** Currencies offered in the account form picker (ISO 4217). */
export const COMMON_CURRENCIES = [
  'EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'NZD', 'SEK', 'NOK',
  'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'TRY', 'ILS', 'AED', 'SAR',
  'INR', 'CNY', 'HKD', 'SGD', 'KRW', 'THB', 'PHP', 'MYR', 'IDR', 'MXN',
  'BRL', 'ARS', 'CLP', 'COP', 'ZAR', 'RUB', 'UAH',
]

/** Currency name for the picker, via Intl (falls back to the code). */
export function currencyLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames(undefined, { type: 'currency' }).of(code)
    return name && name !== code ? `${code} — ${name}` : code
  } catch {
    return code
  }
}

interface FrankfurterResponse {
  base: string
  date: string
  rates: Record<string, number>
}

/**
 * Fetch the latest ECB rates for `currencies` into `base`.
 * Returns a partial map — currencies the ECB doesn't publish (or the base
 * itself) are simply absent and keep their manual value.
 * Throws with a readable message when offline or the base is unsupported.
 */
export async function fetchRates(
  base: string,
  currencies: string[],
): Promise<{ rates: Record<string, number>; date: string }> {
  let res: Response
  try {
    res = await fetch(
      `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}`,
    )
  } catch {
    throw new Error('Could not reach the rate service — are you online?')
  }
  if (!res.ok) {
    throw new Error(
      `No automatic rates available for ${base}. Enter rates manually.`,
    )
  }
  const data = (await res.json()) as FrankfurterResponse
  // Frankfurter returns "1 base = rates[X] units of X"; the app stores the
  // inverse ("1 X = n base"), so flip it.
  const out: Record<string, number> = {}
  for (const cur of currencies) {
    const perBase = data.rates[cur]
    if (cur !== base && perBase > 0) {
      out[cur] = Number((1 / perBase).toPrecision(6))
    }
  }
  return { rates: out, date: data.date }
}

/**
 * Re-express existing rates against a new base currency, e.g. when the user
 * switches base EUR → USD. Returns {} when the new base has no known rate
 * (the user then re-enters or refetches).
 */
export function rebaseRates(
  rates: Record<string, number>,
  oldBase: string,
  newBase: string,
): Record<string, number> {
  if (oldBase === newBase) return { ...rates }
  const newBaseInOld = rates[newBase]
  if (!(newBaseInOld > 0)) return {}
  const out: Record<string, number> = {
    [oldBase]: Number((1 / newBaseInOld).toPrecision(6)),
  }
  for (const [cur, rate] of Object.entries(rates)) {
    if (cur === newBase) continue
    out[cur] = Number((rate / newBaseInOld).toPrecision(6))
  }
  return out
}

/** One day's conversion: 1 unit of `from` = `rate` units of `to`. */
export interface DailyRate {
  rate: number
  /**
   * The ECB publication date actually used. Weekends, holidays and today
   * before ~16:00 CET resolve to the previous working day's rate.
   */
  date: string
  /** Read from the device cache because the rate service could not be reached. */
  offline: boolean
}

/** Why a daily rate is unavailable. */
export class RateLookupError extends Error {
  readonly reason: 'offline' | 'unsupported'
  constructor(message: string, reason: 'offline' | 'unsupported') {
    super(message)
    this.reason = reason
  }
}

const CACHE_KEY = 'budget-analyzer:daily-rates'
const CACHE_LIMIT = 400

interface CachedRate {
  rate: number
  date: string
  /** When it was stored, for pruning. */
  at: number
}

function readCache(): Record<string, CachedRate> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, CachedRate>
  } catch {
    return {}
  }
}

function writeCache(cache: Record<string, CachedRate>): void {
  const entries = Object.entries(cache)
  const kept =
    entries.length > CACHE_LIMIT
      ? entries.sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_LIMIT)
      : entries
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // Storage full or unavailable: the cache is an optimisation only.
  }
}

/** Today as YYYY-MM-DD in the device's time zone. */
function todayISO(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * The ECB rate from `from` to `to` on `day` (YYYY-MM-DD). Past rates never
 * change, so a cached rate published for exactly that day is used without a
 * request. Offline, it falls back to the newest cached rate for the pair and
 * says so via `offline`.
 */
export async function fetchDailyRate(
  from: string,
  to: string,
  day: string,
): Promise<DailyRate> {
  const pairKey = `${from}>${to}`
  const key = `${day}|${pairKey}`
  const cache = readCache()
  const hit = cache[key]
  if (hit && hit.date === day) return { rate: hit.rate, date: hit.date, offline: false }

  // A future date (a planned payment) has no rate yet: use the latest.
  const target = day > todayISO() ? 'latest' : day
  let res: Response
  try {
    res = await fetch(
      `https://api.frankfurter.dev/v1/${target}?base=${encodeURIComponent(from)}&symbols=${encodeURIComponent(to)}`,
    )
  } catch {
    // Offline: the saved rate for this pair published nearest that day.
    const distance = (d: string) => Math.abs(Date.parse(d) - Date.parse(day))
    const fallback =
      hit ??
      Object.entries(cache)
        .filter(([k]) => k.endsWith(`|${pairKey}`))
        .map(([, v]) => v)
        .sort((a, b) => distance(a.date) - distance(b.date))[0]
    if (fallback) return { rate: fallback.rate, date: fallback.date, offline: true }
    throw new RateLookupError('No connection and no saved rate.', 'offline')
  }
  const data = res.ok ? ((await res.json()) as FrankfurterResponse) : null
  const rate = data?.rates[to]
  if (!data || !(rate && rate > 0)) {
    throw new RateLookupError(
      `The ECB does not publish a ${from} to ${to} rate.`,
      'unsupported',
    )
  }
  cache[key] = { rate, date: data.date, at: Date.now() }
  writeCache(cache)
  return { rate, date: data.date, offline: false }
}

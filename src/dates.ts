// Dates in the UI. Every word the app shows is English, so its dates are too:
// formatting them with the phone's language put "dic" and "mar" beside
// English labels. Numbers keep the phone's own format (see `formatCents`):
// a decimal comma is a convention, not a second language.
export const DATE_LOCALE = 'en-GB'

/**
 * A day as YYYY-MM-DD in local time. `toISOString` would give UTC's day,
 * which in Italy is still yesterday until 1 a.m. (2 a.m. in summer).
 */
export function localISODate(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Format a YYYY-MM-DD day (read as local midnight) or a Date. */
export function formatDate(
  value: string | Date,
  options: Intl.DateTimeFormatOptions,
): string {
  const d = typeof value === 'string' ? new Date(`${value}T00:00:00`) : value
  return d.toLocaleDateString(DATE_LOCALE, options)
}

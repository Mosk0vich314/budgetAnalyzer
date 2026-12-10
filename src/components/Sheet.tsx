import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Every bottom sheet goes through this, so each one behaves as a modal dialog:
 * announced as a dialog named by its first heading, closed by Escape or a tap
 * on the backdrop, keeps Tab inside while open, and hands focus back to the
 * control that opened it.
 */
export function Sheet({
  onClose,
  tall = false,
  children,
}: {
  onClose: () => void
  /** Long content (review, tuner): caps the height and scrolls inside. */
  tall?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  // Read during the first render, before any autoFocus inside the sheet runs,
  // so this is still the control the user activated to open it.
  const [opener] = useState(() => document.activeElement as HTMLElement | null)
  // Whatever took focus on mount (an autoFocus field). Kept in a ref so a
  // re-run of the effect (React StrictMode) puts focus back there.
  const initialFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const sheet = ref.current
    if (!sheet) return
    const heading = sheet.querySelector('h2')
    if (heading) {
      if (!heading.id) heading.id = titleId
      sheet.setAttribute('aria-labelledby', heading.id)
    }
    const active = document.activeElement as HTMLElement | null
    if (active && sheet.contains(active)) initialFocus.current = active
    else if (initialFocus.current?.isConnected) initialFocus.current.focus()
    else sheet.focus()
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [titleId, opener])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !ref.current) return
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetParent !== null,
    )
    if (items.length === 0) {
      e.preventDefault()
      return
    }
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === ref.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className={tall ? 'sheet tall' : 'sheet'}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  )
}

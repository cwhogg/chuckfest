'use client'

import { useEffect, useState } from 'react'
import { pageIsCurrent } from '@/lib/freshness'

/**
 * Tells someone with an old tab open that the site has been updated, with a button to reload.
 * It checks when the tab comes back into view and every ten minutes while it stays open.
 */
export function UpdateNotice() {
  const [stale, setStale] = useState(false)

  useEffect(() => {
    let stopped = false
    const check = () => {
      if (document.hidden) return
      pageIsCurrent().then((current) => {
        if (!stopped && !current) setStale(true)
      })
    }
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, 10 * 60_000)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [])

  if (!stale) return null
  return (
    <div role="status" className="border-b border-gold bg-gold-soft px-4 py-2.5 text-center text-sm text-bark">
      <span className="font-semibold">Chuckfest has been updated.</span> Reload to get the latest version.{' '}
      <button type="button" onClick={() => window.location.reload()} className="ml-1 rounded-md bg-bark px-2.5 py-1 font-semibold text-card">
        Reload
      </button>
    </div>
  )
}

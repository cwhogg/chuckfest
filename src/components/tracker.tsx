'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { PRESSABLE, flush, harmlessNotice, labelOf, track } from '@/lib/track'

/**
 * Records page views, presses and errors for the signed-in member (see src/lib/track.ts).
 * Mounted once in each signed-in layout or page.
 */
export function Tracker() {
  const pathname = usePathname()

  // One view per page, including moves between pages without a full load.
  useEffect(() => {
    track('view', undefined, pathname)
  }, [pathname])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target.closest(PRESSABLE) : null
      if (target) track('click', labelOf(target))
    }
    const onError = (e: ErrorEvent) => {
      if (!harmlessNotice(e.message ?? '')) track('error', e.message || 'Script error')
    }
    const onRejection = (e: PromiseRejectionEvent) => track('error', e.reason instanceof Error ? e.reason.message : String(e.reason ?? 'Unhandled rejection'))
    const onHide = () => {
      if (document.hidden) flush()
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
    }
  }, [])

  return null
}

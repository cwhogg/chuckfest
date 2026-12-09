'use client'

import { useEffect } from 'react'

/**
 * Registers the service worker that lets the trail map open with no signal (public/sw.js).
 * Only in the deployed app: in development it would hold on to code that is being changed.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // The app works without it; only the offline map is unavailable.
    })
  }, [])
  return null
}

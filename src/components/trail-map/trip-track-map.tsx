'use client'

import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Maximize2 } from 'lucide-react'
import type { TracksPreview } from '@/lib/track-preview'
import { TRACK_COLORS } from './style'

const Live = dynamic(() => import('./trip-track-map-live'), { ssr: false })

/**
 * A small map of one trip's tracks, for a page that lists many trips. A phone can only draw a
 * handful of maps at once, so each is drawn when it comes near the screen and let go when it
 * is scrolled well away.
 */
export function TripTrackMap({ year, place, preview }: { year: number; place: string | null; preview: TracksPreview }) {
  const frame = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const href = `/map#year-${year}`

  useEffect(() => {
    const node = frame.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const watch = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '350px 0px' })
    watch.observe(node)
    return () => watch.disconnect()
  }, [])

  return (
    <div className="border-t border-line">
      <div ref={frame} className="relative isolate h-60 bg-[#f1efe4] sm:h-80">
        {near && <Live preview={preview} />}
        {/* The whole map is the way to the big one; the credit in its corner stays reachable above it. */}
        <Link href={href} aria-label={`Open the ${year} tracks${place ? `, ${place},` : ''} on the big map`} className="absolute inset-0 z-[1]" />
        <span aria-hidden className="pointer-events-none absolute right-2.5 top-2.5 z-[2] inline-flex items-center gap-1.5 rounded-lg border border-line bg-card/95 px-2.5 py-1.5 text-xs font-semibold text-ink shadow-sm">
          <Maximize2 size={13} /> Open in Map
        </span>
      </div>
      <ul className="space-y-1 px-4 py-3 text-sm sm:px-5">
        {preview.tracks.map((t, i) => (
          <li key={i} className="flex items-baseline gap-2">
            <span aria-hidden className="h-1.5 w-6 shrink-0 -translate-y-0.5 rounded-full" style={{ backgroundColor: TRACK_COLORS[i % TRACK_COLORS.length] }} />
            <span className="min-w-0 leading-snug text-ink">{t.name}</span>
            <span className="shrink-0 text-muted">
              {t.miles} mi{t.gainFt != null ? `, ${t.gainFt.toLocaleString()} ft gain` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

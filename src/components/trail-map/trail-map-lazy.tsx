'use client'

import dynamic from 'next/dynamic'

/** The trail map draws with WebGL in the browser, so it is loaded there and not on the server. */
export const TrailMapLazy = dynamic(() => import('./trail-map').then((m) => m.TrailMap), {
  ssr: false,
  loading: () => <div className="grid h-[60dvh] place-items-center rounded-xl bg-[#f1efe4] text-sm text-muted">Loading the map…</div>,
})

'use client'

import dynamic from 'next/dynamic'

/** The trail map draws with WebGL in the browser, so it is loaded there and not on the server. */
export const TrailMapLazy = dynamic(() => import('./trail-map').then((m) => m.TrailMap), {
  ssr: false,
  loading: () => <div className="fixed inset-x-0 bottom-[calc(57px+env(safe-area-inset-bottom))] top-14 grid place-items-center bg-[#f1efe4] text-sm text-muted sm:static sm:h-[calc(100dvh-7.5rem)] sm:rounded-xl">Loading the map…</div>,
})

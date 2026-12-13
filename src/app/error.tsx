'use client'

import { useEffect } from 'react'
import { flush, track } from '@/lib/track'

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
    // Tell the admins: someone was shown the "hit a snag" page.
    track('error', `Page failed to load: ${error instanceof Error ? error.message : String(error)}`)
    flush()
  }, [error])

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <h1 className="text-3xl font-bold">That page hit a snag</h1>
      <p className="mt-3 text-[17px] text-ink/80">
        Something went wrong on our side while loading this page. Nothing you entered elsewhere was lost. Try again, and if it keeps happening, tell an admin.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" onClick={() => retry()} className="h-11 rounded-lg bg-pine px-5 font-semibold text-card hover:bg-pine/90">
          Try again
        </button>
        {/* A full page load on purpose: the app's client state may be what broke. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="inline-flex h-11 items-center rounded-lg border border-line bg-card px-5 font-semibold text-ink hover:bg-paper">
          Go to the home page
        </a>
      </div>
    </main>
  )
}

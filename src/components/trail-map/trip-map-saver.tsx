'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, Circle, CloudDownload, RefreshCw, Share, X } from 'lucide-react'
import { cn } from '@/components/ui'
import { formatBytes, planCount, planDownload, type SavedRegion } from '@/lib/offline-map'
import { appleBrowser, isAppleMobile, savedState, type TripMap, type TripMapReport } from '@/lib/trip-map'
import { reportProblem } from '@/lib/track'
import { checkRegion, deleteRegion, downloadRegion, dropRegion, keepStorage, listRegions, offlineSupported, saveShell, shellSaved, type Progress } from './offline'

const PROVEN_KEY = 'cf-trip-map-offline-ok'
const PROVEN_SENT_KEY = 'cf-trip-map-offline-ok-sent'
const CLOSED_KEY = 'cf-trip-map-panel-closed'
const RELOADED_KEY = 'cf-trip-map-reloaded'

const read = (store: 'local' | 'session', key: string) => {
  try {
    return (store === 'local' ? localStorage : sessionStorage).getItem(key)
  } catch {
    return null
  }
}
const write = (store: 'local' | 'session', key: string, value: string) => {
  try {
    ;(store === 'local' ? localStorage : sessionStorage).setItem(key, value)
  } catch {
    // Private browsing: it simply is not remembered.
  }
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** What this phone is, read once: this component only ever runs in the browser. */
function device() {
  const ua = navigator.userAgent
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  return { supported: offlineSupported(), apple: isAppleMobile(ua, navigator.maxTouchPoints), browser: appleBrowser(ua), installed }
}

/**
 * Saving the trip map to this phone: one button, and then proof. The admins choose the area
 * (Admin, then Map); here a member downloads it, and the panel keeps checking that it is really
 * still on the phone, because phones can clear a site's saved data without saying so.
 *
 * On an iPhone the download is offered inside the Home Screen app, where saved data is kept,
 * rather than in the browser, where it can be cleared after a week without a visit.
 */
export function TripMapSaver({
  tripMap,
  isAdmin,
  shownOffline,
  report,
}: {
  tripMap: TripMap | null
  isAdmin: boolean
  /** True once the map has finished drawing while the phone had no connection. */
  shownOffline: boolean
  report: (r: TripMapReport) => Promise<unknown>
}) {
  const [on] = useState(device)
  const [regions, setRegions] = useState<SavedRegion[]>(() => listRegions().filter((r) => r.trip))
  const [progress, setProgress] = useState<Progress | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [found, setFound] = useState<number | null>(null)
  const [missing, setMissing] = useState(false)
  const [pageSaved, setPageSaved] = useState<boolean | null>(null)
  const [proven, setProven] = useState(() => read('local', PROVEN_KEY))
  const [inBrowserAnyway, setInBrowserAnyway] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const abort = useRef<AbortController | null>(null)

  const mine = useMemo(() => (tripMap ? regions.filter((r) => r.trip?.tripId === tripMap.tripId) : []), [regions, tripMap])
  const saved = mine.at(-1) ?? null
  const state = missing && !saved ? 'missing' : savedState(saved?.trip ?? null, tripMap)
  const stamp = saved?.trip ? `${saved.trip.tripId}:${saved.trip.version}` : null
  const [open, setOpen] = useState(() => read('session', CLOSED_KEY) !== 'yes')

  const tell = useCallback(
    (status: TripMapReport['status'], region: SavedRegion | null) => {
      if (!tripMap) return
      void report({ status, tripId: tripMap.tripId, version: region?.trip?.version ?? tripMap.version, bytes: region?.bytes ?? 0, installed: on.installed }).catch(() => {})
    },
    [report, tripMap, on.installed],
  )

  // Is the saved map really still here? Checked every time the page opens.
  useEffect(() => {
    if (!saved) return
    let stop = false
    void (async () => {
      const check = await checkRegion(saved)
      if (stop) return
      if (!check.ok) {
        await dropRegion(saved.id)
        if (stop) return
        setRegions(listRegions().filter((r) => r.trip))
        setMissing(true)
        setOpen(true)
        tell('missing', saved)
        reportProblem('The saved trip map was gone from this phone: the phone cleared it')
        return
      }
      setFound(check.found)
      void keepStorage()
      let page = await shellSaved().catch(() => false)
      // The page itself can lag behind the map pieces (a new version of the app, or a first visit): save it now.
      if (!page && navigator.onLine) page = await saveShell().catch(() => false)
      if (!stop) setPageSaved(page)
    })()
    return () => {
      stop = true
    }
  }, [saved, tell])

  // Proof that it works: the map drew itself with no connection.
  useEffect(() => {
    if (!shownOffline || !stamp) return
    write('local', PROVEN_KEY, `${stamp}|${new Date().toISOString()}`)
    const timer = setTimeout(() => setProven(read('local', PROVEN_KEY)), 0)
    return () => clearTimeout(timer)
  }, [shownOffline, stamp])
  const provenAt = proven && stamp && proven.startsWith(`${stamp}|`) ? proven.slice(stamp.length + 1) : null
  // Tell the site about that proof the next time there is a connection.
  useEffect(() => {
    if (!provenAt || !navigator.onLine || read('local', PROVEN_SENT_KEY) === proven) return
    write('local', PROVEN_SENT_KEY, proven ?? '')
    tell('offline_ok', saved)
  }, [provenAt, proven, saved, tell])

  async function download() {
    if (!tripMap) return
    setNote(null)
    setMissing(false)
    const plan = planDownload(tripMap.bbox)
    abort.current = new AbortController()
    setProgress({ done: 0, total: planCount(plan), bytes: 0 })
    try {
      const region = await downloadRegion(tripMap.name, tripMap.bbox, plan, setProgress, abort.current.signal, { tripId: tripMap.tripId, version: tripMap.version })
      const page = await saveShell().catch(() => false)
      await keepStorage()
      // Only now, with the new copy safely here, let go of any older copy of the trip map.
      for (const old of mine) await deleteRegion(old.id)
      setRegions(listRegions().filter((r) => r.trip))
      tell('saved', region)
      // The page is saved by the service worker, which on a first visit only takes over after one reload.
      if (!page && read('session', RELOADED_KEY) !== 'yes') {
        write('session', RELOADED_KEY, 'yes')
        location.reload()
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      setNote(message === 'cancelled' ? 'Download stopped. Nothing was saved.' : message && message !== 'failed' ? message : 'The download did not finish. Check your connection and try again.')
      if (message !== 'cancelled') reportProblem(`Trip map download failed: ${message || 'unknown reason'}`)
    } finally {
      setProgress(null)
      abort.current = null
    }
  }

  async function remove() {
    for (const region of mine) await deleteRegion(region.id)
    setRegions(listRegions().filter((r) => r.trip))
    setConfirmRemove(false)
    setFound(null)
    tell('removed', saved)
  }

  const close = () => {
    setOpen(false)
    write('session', CLOSED_KEY, 'yes')
  }

  const size = useMemo(() => (tripMap ? formatBytes(planDownload(tripMap.bbox).estimatedBytes) : ''), [tripMap])
  const needsHomeScreen = on.apple && !on.installed && !inBrowserAnyway && state !== 'current' && state !== 'outdated'
  const pill =
    state === 'current'
      ? { text: 'Saved on this phone', icon: <Check size={17} aria-hidden />, tone: 'border-pine bg-pine text-card' }
      : state === 'outdated'
        ? { text: 'Update the saved map', icon: <RefreshCw size={17} aria-hidden />, tone: 'border-gold bg-gold-soft text-bark' }
        : state === 'missing'
          ? { text: 'Saved map is gone', icon: <AlertTriangle size={17} aria-hidden />, tone: 'border-ember bg-ember text-card' }
          : { text: 'Save for offline', icon: <CloudDownload size={17} aria-hidden />, tone: 'border-line bg-card text-ink' }

  const downloadButton = (label: string) => (
    <button type="button" onClick={download} className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-pine px-4 text-[15px] font-semibold text-card">
      <CloudDownload size={18} aria-hidden /> {label}
    </button>
  )

  return (
    <div className="absolute bottom-10 left-3 z-10 flex max-w-[calc(100%-5.5rem)] flex-col items-start gap-2">
      {open && (
        <section aria-label="Trip map on this phone" className="w-[21rem] max-w-full rounded-xl border border-line bg-card p-4 text-ink shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-base font-semibold leading-snug">
              {!on.supported || !tripMap
                ? 'Trip map'
                : progress
                  ? 'Saving the trip map'
                  : state === 'current'
                    ? 'The trip map is saved on this phone'
                    : state === 'outdated'
                      ? 'The trip map has changed'
                      : state === 'missing'
                        ? 'The saved map is no longer on this phone'
                        : needsHomeScreen
                          ? 'First, put Chuckfest on your Home Screen'
                          : 'Save the trip map to this phone'}
            </h2>
            <button type="button" onClick={close} aria-label="Close" className="-mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-paper">
              <X size={17} />
            </button>
          </div>

          {!on.supported ? (
            <p className="mt-1 text-sm text-muted">This browser cannot save maps. On an iPhone, open Chuckfest in Safari; on Android, in Chrome.</p>
          ) : !tripMap ? (
            <p className="mt-1 text-sm text-muted">
              {isAdmin ? (
                <>
                  No trip area has been set yet. Set it in{' '}
                  <Link href="/admin/map" className="font-semibold text-lake">
                    Admin, then Map
                  </Link>
                  , under Offline.
                </>
              ) : (
                'The trip map is not ready yet. It will appear here once the admins have set the area.'
              )}
            </p>
          ) : progress ? (
            <div className="mt-2">
              <p className="text-sm">
                {progress.done.toLocaleString()} of {progress.total.toLocaleString()} pieces, {formatBytes(progress.bytes)}. Keep this page open.
              </p>
              <progress value={progress.done} max={progress.total} className="mt-2 h-2.5 w-full overflow-hidden rounded-full accent-pine" />
              <button type="button" onClick={() => abort.current?.abort()} className="mt-3 h-10 rounded-lg border border-line bg-card px-3 text-sm font-semibold">
                Stop
              </button>
            </div>
          ) : state === 'current' && saved ? (
            <div className="mt-1">
              <p className="text-sm text-muted">
                {saved.name}, {formatBytes(saved.bytes)}, saved {day(saved.savedAt)}.
              </p>
              <ul className="mt-3 space-y-2 text-sm">
                <Tick done={found != null}>{found != null ? `All ${found.toLocaleString()} map pieces are on this phone (checked just now).` : 'Checking the map pieces…'}</Tick>
                <Tick done={pageSaved === true}>
                  {pageSaved === false ? (
                    <>
                      The map page itself is not saved yet.{' '}
                      <button type="button" className="font-semibold text-lake underline" onClick={() => saveShell().then((ok) => (ok ? setPageSaved(true) : location.reload()))}>
                        Finish saving
                      </button>
                    </>
                  ) : (
                    'The map page is saved, so it opens with no signal.'
                  )}
                </Tick>
                <Tick done={Boolean(provenAt)}>
                  {provenAt
                    ? `Opened with no signal on ${day(provenAt)}: it works.`
                    : 'Not yet tried with no signal. To be sure: turn on airplane mode, close Chuckfest, and open it again.'}
                </Tick>
              </ul>
              {on.apple && !on.installed && (
                <p className="mt-3 rounded-lg bg-gold-soft px-3 py-2 text-sm text-bark">
                  This copy is in the browser, which an iPhone can clear after a week without a visit. To keep it for good, add Chuckfest to your Home Screen, open it from the icon, and save the map there.
                </p>
              )}
              {confirmRemove ? (
                <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  Remove the map from this phone?
                  <button type="button" onClick={remove} className="h-9 rounded-lg bg-ember px-3 font-semibold text-card">
                    Remove
                  </button>
                  <button type="button" onClick={() => setConfirmRemove(false)} className="h-9 rounded-lg border border-line px-3 font-semibold">
                    Keep it
                  </button>
                </p>
              ) : (
                <button type="button" onClick={() => setConfirmRemove(true)} className="mt-3 text-sm font-semibold text-muted underline">
                  Remove from this phone
                </button>
              )}
            </div>
          ) : state === 'outdated' ? (
            <div className="mt-1">
              <p className="text-sm text-muted">The admins changed the area since you saved it. Your saved copy keeps working until the new one is safely here.</p>
              {downloadButton(`Update (about ${size})`)}
            </div>
          ) : needsHomeScreen ? (
            <div className="mt-1">
              {state === 'missing' && <p className="mb-2 rounded-lg bg-ember-soft px-3 py-2 text-sm text-ember">The phone cleared the copy that was saved in the browser.</p>}
              <p className="text-sm text-muted">An iPhone only keeps a saved map for good inside the Home Screen app. Saved in the browser, it can be cleared after a week.</p>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
                {on.browser === 'other' && (
                  <li>
                    This page is open inside another app. Open <span className="font-semibold">{location.host}</span> in Safari first.
                  </li>
                )}
                <li>
                  Tap <Share size={15} className="mx-0.5 inline -translate-y-0.5" aria-hidden />
                  <span className="font-semibold">Share</span> {on.browser === 'chrome' ? 'at the top right of Chrome' : 'at the bottom of Safari'}.
                </li>
                <li>
                  Choose <span className="font-semibold">Add to Home Screen</span>, then Add.
                </li>
                <li>Open Chuckfest from the new icon. It signs you in by itself. Go to Map and press Download.</li>
              </ol>
              <p className="mt-3 text-sm text-muted">Already have a Chuckfest icon? Open that. If it asks you to sign in, type the code from the sign-in email there: the button in the email opens Safari, not the app.</p>
              <button type="button" onClick={() => setInBrowserAnyway(true)} className="mt-3 text-sm font-semibold text-muted underline">
                Save it in this browser anyway
              </button>
            </div>
          ) : (
            <div className="mt-1">
              {state === 'missing' && <p className="mb-2 rounded-lg bg-ember-soft px-3 py-2 text-sm text-ember">The phone cleared it. Download it again while you have signal.</p>}
              <p className="text-sm text-muted">
                {tripMap.name}, about {size}. Use Wi-Fi if you can. Afterwards the map, the route and your location work with no signal.
              </p>
              {on.apple && !on.installed && <p className="mt-2 rounded-lg bg-gold-soft px-3 py-2 text-sm text-bark">Saved in the browser, an iPhone can clear this after a week without a visit.</p>}
              {downloadButton(state === 'missing' ? 'Download again' : 'Download for offline')}
            </div>
          )}
          {note && <p className="mt-2 text-sm text-ember">{note}</p>}
        </section>
      )}
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        className={cn('inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold shadow-md', pill.tone)}
      >
        {pill.icon} {pill.text}
      </button>
    </div>
  )
}

function Tick({ done, children }: { done: boolean; children: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      {done ? <Check size={17} className="mt-0.5 shrink-0 text-pine" aria-label="Done" /> : <Circle size={17} className="mt-0.5 shrink-0 text-muted" aria-label="Not yet" />}
      <span>{children}</span>
    </li>
  )
}

import type { Bbox } from '@/lib/geo'
import { DOWNLOAD_PARALLEL, SHELL_CACHE, demUrl, planCount, regionCacheName, tilePath, type DownloadPlan, type SavedRegion } from '@/lib/offline-map'

/** Saving map areas on this device, and the page itself, so the trail map opens with no signal. */

const REGIONS_KEY = 'cf-map-regions'

export function listRegions(): SavedRegion[] {
  try {
    const all = JSON.parse(localStorage.getItem(REGIONS_KEY) ?? '[]')
    return Array.isArray(all) ? all : []
  } catch {
    return []
  }
}

const writeRegions = (regions: SavedRegion[]) => localStorage.setItem(REGIONS_KEY, JSON.stringify(regions))

export const offlineSupported = () => typeof caches !== 'undefined' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator

export type Progress = { done: number; total: number; bytes: number }

/**
 * Download every piece in the plan into its own cache, a few at a time. Resolves with the saved
 * region, or throws: 'cancelled' when stopped, otherwise a message to show. A stopped or
 * failed download leaves nothing behind.
 */
export async function downloadRegion(name: string, bbox: Bbox, plan: DownloadPlan, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<SavedRegion> {
  const id = crypto.randomUUID()
  const cacheName = regionCacheName(id)
  const cache = await caches.open(cacheName)
  const urls = [...plan.mapTiles.map((t) => new URL(tilePath(t), location.origin).href), ...plan.fonts.map((f) => new URL(f, location.origin).href), ...plan.demTiles.map(demUrl)]
  const total = planCount(plan)
  let done = 0
  let bytes = 0
  let failed = 0
  let next = 0

  async function one(url: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (signal.aborted) throw new Error('cancelled')
      try {
        // `reload` skips the browser's own copy, so what is saved is what the server has now.
        const response = await fetch(url, { signal, cache: 'reload' })
        if (response.ok) {
          const body = await response.blob()
          bytes += body.size
          await cache.put(url, new Response(body, { status: 200, headers: { 'Content-Type': response.headers.get('Content-Type') ?? 'application/octet-stream' } }))
          return
        }
        // Elevation tiles do not exist everywhere (far out at sea); that is not a failure.
        if (response.status === 404 || response.status === 403) return
      } catch (err) {
        if (signal.aborted) throw new Error('cancelled')
        if (attempt === 2) throw err
      }
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)))
    }
    throw new Error('failed')
  }

  async function worker() {
    while (next < urls.length) {
      const url = urls[next++]
      try {
        await one(url)
      } catch (err) {
        if ((err as Error).message === 'cancelled') throw err
        failed++
      }
      done++
      onProgress({ done, total, bytes })
    }
  }

  try {
    await Promise.all(Array.from({ length: DOWNLOAD_PARALLEL }, worker))
    // A handful of misses still leaves a usable map; many means the connection gave out.
    if (failed > Math.max(3, total * 0.03)) throw new Error(`${failed} of ${total} pieces could not be downloaded. Check your connection and try again.`)
  } catch (err) {
    await caches.delete(cacheName)
    throw err
  }
  const region: SavedRegion = { id, name: name.trim().slice(0, 60) || 'Saved area', bbox, bytes, files: total - failed, savedAt: new Date().toISOString() }
  writeRegions([...listRegions(), region])
  // Ask the browser not to clear this site's storage when the phone runs low on space.
  navigator.storage?.persist?.().catch(() => {})
  return region
}

export async function deleteRegion(id: string): Promise<SavedRegion[]> {
  await caches.delete(regionCacheName(id))
  const left = listRegions().filter((r) => r.id !== id)
  writeRegions(left)
  // With no areas left there is nothing to open offline, so the saved page goes too.
  if (!left.length) await caches.delete(SHELL_CACHE)
  return left
}

/**
 * Save the map page and the files it runs on, so the page opens with no signal. Resolves true
 * once the service worker has everything. False means the page is not saved yet (often because
 * the service worker only takes over after one reload).
 */
export async function saveShell(): Promise<boolean> {
  if (!offlineSupported()) return false
  const registration = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 8000))])
  const worker = registration?.active
  if (!worker) return false
  const files = new Set<string>()
  const add = (url: string | null | undefined) => {
    if (!url) return
    const u = new URL(url, location.href)
    if (u.origin === location.origin && (u.pathname.startsWith('/_next/static/') || u.pathname.startsWith('/map-worker/'))) files.add(u.href)
  }
  document.querySelectorAll<HTMLScriptElement>('script[src]').forEach((s) => add(s.src))
  document.querySelectorAll<HTMLLinkElement>('link[href]').forEach((l) => add(l.href))
  for (const entry of performance.getEntriesByType('resource')) add(entry.name)
  return new Promise<boolean>((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(false), 60_000)
    channel.port1.onmessage = (e) => {
      clearTimeout(timer)
      resolve(Boolean(e.data?.ok))
    }
    worker.postMessage({ type: 'save-shell', page: location.pathname, files: [...files] }, [channel.port2])
  })
}

/** Is the map page itself saved for offline use? */
export async function shellSaved(): Promise<boolean> {
  if (typeof caches === 'undefined') return false
  const shell = await caches.open(SHELL_CACHE)
  return Boolean(await shell.match(location.pathname))
}

/** On sign-out: the saved page was made for the member who was signed in. Saved map areas are not personal and stay. */
export async function forgetSavedPage() {
  if (typeof caches !== 'undefined') await caches.delete(SHELL_CACHE)
}

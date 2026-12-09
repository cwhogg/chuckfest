// Chuckfest service worker. Its one job is the admins' map (Admin, then Map) with no signal:
//  - map tiles, elevation tiles and lettering come from the areas a member saved on the map page
//  - the map page itself, and the code it runs on, are kept once a member has saved an area
// Everything else goes to the network exactly as it would without this file.

const SHELL = 'cf-shell'
const DEM_HOST = 'elevation-tiles-prod.s3.amazonaws.com'
const OFFLINE_PAGES = ['/admin/map']
const MAX_SHELL_FILES = 400

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

const isMapPiece = (url) =>
  url.hostname === DEM_HOST || (url.origin === self.location.origin && (url.pathname.startsWith('/api/map/tiles/') || url.pathname.startsWith('/api/map/fonts/')))
const isAppCode = (url) => url.origin === self.location.origin && (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/map-worker/'))

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (isMapPiece(url)) return event.respondWith(mapPiece(request))
  if (isAppCode(url)) return event.respondWith(appCode(request))
  if (url.origin === self.location.origin && request.mode === 'navigate') return event.respondWith(page(request, url))
})

/** A saved copy if there is one in any saved area, otherwise the network. */
async function mapPiece(request) {
  const saved = await caches.match(request.url, { ignoreVary: true })
  return saved || fetch(request)
}

/** App code is named by its contents, so a saved copy is always right. New files are kept only once the map page has been saved. */
async function appCode(request) {
  const saved = await caches.match(request.url, { ignoreVary: true })
  if (saved) return saved
  const response = await fetch(request)
  if (response.ok) {
    const shell = await caches.open(SHELL)
    if (await shell.match(OFFLINE_PAGES[0])) {
      await shell.put(request.url, response.clone())
      trim(shell)
    }
  }
  return response
}

/** Keep the shell from growing without limit as new versions of the app are released. */
async function trim(shell) {
  const keys = await shell.keys()
  const code = keys.filter((k) => new URL(k.url).pathname.startsWith('/_next/static/'))
  for (const old of code.slice(0, Math.max(0, code.length - MAX_SHELL_FILES))) await shell.delete(old)
}

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))

/** Pages come from the network. With no signal, or a hopeless one, the saved map page is shown instead. */
async function page(request, url) {
  const shell = await caches.open(SHELL)
  const savedPage = OFFLINE_PAGES.includes(url.pathname) ? await shell.match(url.pathname) : undefined
  try {
    // With a saved copy to fall back on, do not wait long on a weak signal.
    const response = await (savedPage ? Promise.race([fetch(request), timeout(4500)]) : fetch(request))
    if (savedPage && response.ok && !response.redirected && response.type === 'basic') shell.put(url.pathname, response.clone())
    return response
  } catch {
    if (savedPage) return savedPage
    const hasMap = Boolean(await shell.match(OFFLINE_PAGES[0]))
    return new Response(offlinePage(hasMap), { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
}

function offlinePage(hasMap) {
  const body = hasMap
    ? '<p>This page needs a connection. The map is saved on this phone and works without one.</p><p><a href="/admin/map">Open the map</a></p>'
    : '<p>This page needs a connection, and no map area has been saved on this phone yet.</p><p>When you have signal, an admin can open Admin, then Map, and choose Offline to save the trip area.</p>'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline · Chuckfest</title>
<style>body{margin:0;font:17px/1.5 system-ui,sans-serif;background:#f6f5f0;color:#1c241f;display:grid;min-height:100vh;place-items:center}main{max-width:26rem;padding:1.5rem}h1{font-size:1.5rem;margin:0 0 .5rem;color:#14231b}a{display:inline-block;background:#1f5135;color:#fdfdfb;font-weight:600;text-decoration:none;padding:.7rem 1rem;border-radius:.5rem}</style>
</head><body><main><h1>You're offline</h1>${body}</main></body></html>`
}

// The map page asks for itself and the files it runs on to be saved, after a member saves a map area.
self.addEventListener('message', (event) => {
  const data = event.data || {}
  if (data.type !== 'save-shell') return
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL)
      let ok = true
      try {
        const response = await fetch(data.page, { credentials: 'same-origin', cache: 'no-store' })
        if (response.ok && !response.redirected) await shell.put(data.page, response)
        else ok = false
      } catch {
        ok = false
      }
      await Promise.all(
        (data.files || []).map(async (file) => {
          try {
            if (await shell.match(file)) return
            const response = await fetch(file)
            if (response.ok) await shell.put(file, response)
            else ok = false
          } catch {
            ok = false
          }
        }),
      )
      if (event.ports[0]) event.ports[0].postMessage({ ok })
    })(),
  )
})

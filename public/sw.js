// Chuckfest service worker. It does two things. It shows notifications (at the end of this file),
// and it makes the map work with no signal (the Map tab, and the admins' map):
//  - map tiles, elevation tiles and lettering come from the areas saved on this phone
//  - the map page itself, and the code it runs on, are kept once an area has been saved
//  - with no signal, the Home Screen icon opens straight onto the saved map
// Every other request goes to the network exactly as it would without this file.

const SHELL = 'cf-shell'
const DEM_HOST = 'elevation-tiles-prod.s3.amazonaws.com'
// The pages that can be saved. The Map tab comes first: it is where the app opens with no signal.
const OFFLINE_PAGES = ['/map', '/admin/map']
// What the Home Screen icon opens (see src/app/api/app-manifest).
const LAUNCH_PATHS = ['/', '/api/auth/app-launch']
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
    if (await savedMapPage(shell)) {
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

/** The path of a map page saved on this phone, the Map tab first, or undefined. */
async function savedMapPage(shell) {
  for (const path of OFFLINE_PAGES) if (await shell.match(path)) return path
  return undefined
}

/**
 * Pages come from the network. With no signal, or a hopeless one, a saved map page is shown
 * instead. A saved map page is also shown when the site answers with anything but the page
 * itself (a sign-in screen because the session ran out, or an error): a map that was saved
 * must open, whatever else is wrong.
 */
async function page(request, url) {
  const shell = await caches.open(SHELL)
  const savedPage = OFFLINE_PAGES.includes(url.pathname) ? await shell.match(url.pathname) : undefined
  const mapPath = await savedMapPage(shell)
  const launching = LAUNCH_PATHS.includes(url.pathname)
  try {
    // With something saved to fall back on, do not wait long on a weak signal.
    const response = await (savedPage || (launching && mapPath) ? Promise.race([fetch(request), timeout(4500)]) : fetch(request))
    if (savedPage) {
      if (response.ok && !response.redirected && response.type === 'basic') shell.put(url.pathname, response.clone())
      else return savedPage
    }
    return response
  } catch {
    if (savedPage) return savedPage
    // Opening the app from its icon with no signal goes straight to the saved map.
    if (launching && mapPath) return Response.redirect(mapPath, 302)
    return new Response(offlinePage(mapPath), { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
}

function offlinePage(mapPath) {
  const body = mapPath
    ? `<p>This page needs a connection. The map is saved on this phone and works without one.</p><p><a href="${mapPath}">Open the map</a></p>`
    : '<p>This page needs a connection, and the trip map has not been saved on this phone yet.</p><p>When you have signal, open the Map tab and press Download.</p>'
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

// Notifications (see src/server/push.ts). A message arrives as { title, body, url, tag }. Something
// is always shown: a phone stops delivering to an app that receives a message and shows nothing.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Chuckfest', {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag || undefined,
      data: { url: data.url || '/' },
    }),
  )
})

// Tapping a notification opens Chuckfest on the page it is about, in the window that is already
// open if there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin)
  const url = target.origin === self.location.origin ? target.href : self.location.origin + '/'
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const open of windows) {
        try {
          await open.focus()
          await open.navigate(url)
          return
        } catch {
          // That window could not be used; try the next, or open a new one.
        }
      }
      await self.clients.openWindow(url)
    })(),
  )
})

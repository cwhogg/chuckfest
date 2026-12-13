/**
 * The web app manifest: what a phone reads when Chuckfest is added to the Home Screen.
 *
 * An app on the Home Screen does not share the browser's sign-in (on an iPhone it shares nothing
 * with Safari at all), so a member's pages link this with their own key, and the icon then opens
 * /api/auth/app-launch, which signs them in. Without a key the icon simply opens the site.
 * The key is checked when the icon is used, not here.
 */
export function GET(request: Request) {
  const key = new URL(request.url).searchParams.get('k') ?? ''
  const startUrl = /^[\w-]+\.[\w-]+$/.test(key) ? `/api/auth/app-launch?k=${encodeURIComponent(key)}` : '/'
  const manifest = {
    // The same app whichever member's key the icon carries.
    id: '/',
    name: 'Chuckfest',
    short_name: 'Chuckfest',
    description: 'Planning the annual Chuckfest backpacking trip, with a trail map that works offline.',
    start_url: startUrl,
    scope: '/',
    display: 'standalone',
    background_color: '#f6f5f0',
    theme_color: '#f6f5f0',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
  return new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'private, no-store' } })
}

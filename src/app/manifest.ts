import type { MetadataRoute } from 'next'

// Lets the app be added to a phone's Home Screen, where it opens full screen and where
// the phone keeps the trail map saved for offline use.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Chuckfest',
    short_name: 'Chuckfest',
    description: 'Planning the annual Chuckfest backpacking trip, with a trail map that works offline.',
    start_url: '/',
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
}

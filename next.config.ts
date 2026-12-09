import type { NextConfig } from 'next'

// Every page here is per-member and dynamic, so Cache Components is off; external
// map/fire data is cached per request with `fetch(..., { next: { revalidate } })`.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  images: { remotePatterns: [{ protocol: 'https', hostname: '**' }] },
  async redirects() {
    // The map moved under Admin.
    return [{ source: '/map', destination: '/admin/map', permanent: false }]
  },
  async headers() {
    return [
      // The service worker must never be served stale, or phones keep running an old one.
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Content-Type', value: 'application/javascript; charset=utf-8' }] },
      // The map's worker file changes only with the map library's version, which is in its address.
      { source: '/map-worker/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ]
  },
}

export default nextConfig

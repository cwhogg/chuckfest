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
  // Each build knows which commit it was made from, so an open tab can tell when it is out of date (src/lib/freshness.ts).
  env: { NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA ?? 'dev' },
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

// The trail map's rendering library runs part of itself in a web worker, loaded from its own
// file. Copy that file out of node_modules so the app can serve it (and save it for offline use).
// Runs before `next dev` and `next build`; the copy is not committed.
import { cpSync, mkdirSync, readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('node_modules/maplibre-gl/package.json', 'utf8'))
mkdirSync('public/map-worker', { recursive: true })
cpSync('node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', 'public/map-worker/maplibre-gl-worker.mjs')
console.log(`Copied the map worker (maplibre-gl ${version})`)

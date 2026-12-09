import * as maplibregl from 'maplibre-gl'
import mlcontour from 'maplibre-contour'
import { DEM_MAX_ZOOM, DEM_URL } from '@/lib/offline-map'
import { CONTOUR_THRESHOLDS } from './style'

/**
 * How the trail map loads its pieces. Map tiles and lettering are asked for as
 * `cf://tiles/14/2760/6323` and `cf://fonts/Noto Sans Regular/0-255`; this looks in the areas
 * saved on this device first and only then goes to the network, so a saved area works with no
 * signal. Elevation tiles go through the contour library, which the service worker serves
 * from the same saved areas.
 */

let ready: { tiles: string; glyphs: string; contourTiles: string; demTiles: string } | null = null

async function load(path: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const url = `${location.origin}/api/map/${path}`
  if (typeof caches !== 'undefined') {
    const saved = await caches.match(url, { ignoreVary: true }).catch(() => undefined)
    if (saved) return saved.arrayBuffer()
  }
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Map piece ${path} answered ${response.status}`)
  return response.arrayBuffer()
}

export function setUpMapLoading() {
  if (ready) return ready
  // The library's worker is served by this app (scripts/copy-map-worker.mjs), so it can be saved for offline use.
  maplibregl.setWorkerUrl(`${location.origin}/map-worker/maplibre-gl-worker.mjs?v=${maplibregl.getVersion()}`)
  maplibregl.addProtocol('cf', async (params, abort) => {
    const path = params.url.slice('cf://'.length).split('/').map(encodeURIComponent).join('/').replace(/%25([0-9A-F]{2})/gi, '%$1')
    return { data: await load(path, abort.signal) }
  })
  // Contours are worked out on this page rather than in a worker: a little slower, but every
  // elevation request then passes through the service worker, which is what serves them offline.
  const dem = new mlcontour.DemSource({ url: DEM_URL, encoding: 'terrarium', maxzoom: DEM_MAX_ZOOM, worker: false, cacheSize: 150, timeoutMs: 15_000 })
  dem.setupMaplibre(maplibregl)
  ready = {
    tiles: 'cf://tiles/{z}/{x}/{y}',
    glyphs: 'cf://fonts/{fontstack}/{range}',
    contourTiles: dem.contourProtocolUrl({ multiplier: 3.28084, overzoom: 1, thresholds: CONTOUR_THRESHOLDS, elevationKey: 'ele', levelKey: 'level', contourLayer: 'contours' }),
    demTiles: dem.sharedDemProtocolUrl,
  }
  return ready
}

export const MAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>. Elevation: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">Terrain Tiles</a>'

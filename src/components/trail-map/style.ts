import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { DEM_MAX_ZOOM, MAP_MAX_ZOOM } from '@/lib/offline-map'

/**
 * A hiking map drawn from OpenStreetMap data: trails and their names, contour lines in feet,
 * shaded relief, lakes and streams, peaks and passes with elevations, camps and trailheads.
 * `tiles` and `glyphs` are addresses the trail map's own loader understands (see protocol.ts).
 */

const C = {
  land: '#f1efe4',
  wood: '#d6e3c8',
  grass: '#e2ebcf',
  rock: '#e6e2d9',
  ice: '#f1f8fb',
  wetland: '#d2e4dc',
  sand: '#efe6c8',
  water: '#a8cde4',
  waterLine: '#6fa8cb',
  waterText: '#2a678f',
  contour: '#a9763f',
  park: '#4f8a55',
  roadMajor: '#e9a551',
  roadMid: '#f3d58f',
  roadMinor: '#ffffff',
  roadCasing: '#c9c2ae',
  track: '#8f6f43',
  trail: '#b3311c',
  text: '#2f2a22',
  peak: '#5a4028',
  halo: '#fbfaf4',
}

const REGULAR = ['Noto Sans Regular']
const BOLD = ['Noto Sans Bold']
const ITALIC = ['Noto Sans Italic']

/** Names in English where the map has them. */
const NAME = ['coalesce', ['get', 'name:en'], ['get', 'name']] as unknown as string

const labelPaint = (color: string) => ({ 'text-color': color, 'text-halo-color': C.halo, 'text-halo-width': 1.4, 'text-halo-blur': 0.4 })

export function trailMapStyle(opts: { tiles: string; glyphs: string; contourTiles: string; demTiles: string; attribution: string }): StyleSpecification {
  const layers: LayerSpecification[] = [
    { id: 'land', type: 'background', paint: { 'background-color': C.land } },

    // Ground cover
    { id: 'wood', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'wood'], paint: { 'fill-color': C.wood, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 12, 0.85] } },
    { id: 'grass', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'grass'], paint: { 'fill-color': C.grass, 'fill-opacity': 0.8 } },
    { id: 'rock', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'rock'], paint: { 'fill-color': C.rock } },
    { id: 'sand', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'sand'], paint: { 'fill-color': C.sand } },
    { id: 'wetland', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'wetland'], paint: { 'fill-color': C.wetland } },
    { id: 'ice', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'ice'], paint: { 'fill-color': C.ice, 'fill-outline-color': '#9cc3d6' } },

    // Shape of the land
    {
      id: 'relief',
      type: 'hillshade',
      source: 'dem',
      paint: { 'hillshade-exaggeration': 0.32, 'hillshade-shadow-color': '#4f4638', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#6b5d49' },
    },
    {
      id: 'contour',
      type: 'line',
      source: 'contours',
      'source-layer': 'contours',
      paint: {
        'line-color': C.contour,
        'line-opacity': ['match', ['get', 'level'], 1, 0.75, 0.42],
        'line-width': ['match', ['get', 'level'], 1, 1.1, 0.6],
      },
    },

    // Water
    { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', filter: ['!=', ['get', 'intermittent'], 1], paint: { 'fill-color': C.water } },
    { id: 'water-seasonal', type: 'fill', source: 'osm', 'source-layer': 'water', filter: ['==', ['get', 'intermittent'], 1], paint: { 'fill-color': C.water, 'fill-opacity': 0.45 } },
    {
      id: 'stream',
      type: 'line',
      source: 'osm',
      'source-layer': 'waterway',
      filter: ['!=', ['get', 'intermittent'], 1],
      paint: { 'line-color': C.waterLine, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, ['match', ['get', 'class'], 'river', 1.2, 0.4], 15, ['match', ['get', 'class'], 'river', 3.5, 1.4]] },
    },
    {
      id: 'stream-seasonal',
      type: 'line',
      source: 'osm',
      'source-layer': 'waterway',
      filter: ['==', ['get', 'intermittent'], 1],
      paint: { 'line-color': C.waterLine, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 15, 1.2], 'line-dasharray': [3, 2] },
    },

    // Parks and wilderness
    {
      id: 'park-edge',
      type: 'line',
      source: 'osm',
      'source-layer': 'park',
      paint: { 'line-color': C.park, 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.8, 14, 2], 'line-dasharray': [4, 2] },
    },

    // Roads, from least to most important
    {
      id: 'track',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      minzoom: 11,
      filter: ['==', ['get', 'class'], 'track'],
      layout: { 'line-cap': 'butt' },
      paint: { 'line-color': C.track, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 16, 2], 'line-dasharray': [5, 2] },
    },
    {
      id: 'road-casing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      minzoom: 9,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': C.roadCasing, 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 9, 1.4, 16, ['match', ['get', 'class'], ['minor', 'service'], 7, 11]] },
    },
    {
      id: 'road-minor',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      minzoom: 9,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': C.roadMinor, 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 9, 0.6, 16, 5] },
    },
    {
      id: 'road-mid',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['tertiary', 'secondary']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': C.roadMid, 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 6, 0.5, 16, 8] },
    },
    {
      id: 'road-major',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'trunk', 'motorway']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': C.roadMajor, 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 6, 0.9, 16, 9] },
    },

    // Trails: a pale backing so the dashes read over any ground, then the dashes
    {
      id: 'trail-backing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'path'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': C.halo, 'line-opacity': 0.7, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2, 16, 5] },
    },
    {
      id: 'trail',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'path'],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': C.trail, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.9, 16, 2.4], 'line-dasharray': [4, 1.5] },
    },

    // Labels. The trip's own tracks are drawn just beneath these (see TRACKS_BELOW).
    {
      id: 'contour-label',
      type: 'symbol',
      source: 'contours',
      'source-layer': 'contours',
      minzoom: 12,
      filter: ['>', ['get', 'level'], 0],
      layout: { 'symbol-placement': 'line', 'text-size': 10, 'text-field': ['number-format', ['get', 'ele'], {}], 'text-font': REGULAR, 'symbol-spacing': 350 },
      paint: { 'text-color': '#8a5c2a', 'text-halo-color': C.halo, 'text-halo-width': 1.2 },
    },
    {
      id: 'stream-name',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'waterway',
      minzoom: 12,
      layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ITALIC, 'text-size': 11, 'symbol-spacing': 400 },
      paint: labelPaint(C.waterText),
    },
    {
      id: 'trail-name',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'transportation_name',
      minzoom: 13,
      filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]],
      layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': REGULAR, 'text-size': 11, 'symbol-spacing': 320, 'text-offset': [0, -0.9] },
      paint: labelPaint('#7d2313'),
    },
    {
      id: 'road-name',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'transportation_name',
      minzoom: 11,
      filter: ['!', ['in', ['get', 'class'], ['literal', ['path', 'track']]]],
      layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name'], ['get', 'ref']], 'text-font': REGULAR, 'text-size': 11, 'symbol-spacing': 400 },
      paint: labelPaint('#5c5546'),
    },
    {
      id: 'lake-name',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'water_name',
      layout: { 'text-field': NAME, 'text-font': ITALIC, 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10, 15, 13], 'text-max-width': 6 },
      paint: labelPaint(C.waterText),
    },
    {
      id: 'camp',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'poi',
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', ['campsite', 'lodging', 'shelter', 'parking', 'information', 'ranger_station']]],
      layout: {
        'icon-image': ['match', ['get', 'class'], 'campsite', 'cf-camp', 'parking', 'cf-parking', 'cf-dot'],
        'icon-size': 1,
        'text-field': NAME,
        'text-font': REGULAR,
        'text-size': 11,
        'text-anchor': 'top',
        'text-offset': [0, 0.8],
        'text-max-width': 7,
        'text-optional': true,
      },
      paint: labelPaint(C.text),
    },
    {
      id: 'peak',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'mountain_peak',
      minzoom: 9,
      filter: ['all', ['in', ['get', 'class'], ['literal', ['peak', 'saddle', 'volcano']]], ['<=', ['get', 'rank'], ['interpolate', ['linear'], ['zoom'], 9, 1, 12, 3, 13, 9]]],
      layout: {
        'icon-image': ['match', ['get', 'class'], 'saddle', 'cf-pass', 'cf-peak'],
        'text-field': ['case', ['has', 'ele_ft'], ['concat', NAME, '\n', ['number-format', ['get', 'ele_ft'], {}], ' ft'], NAME],
        'text-font': BOLD,
        'text-size': 11,
        'text-anchor': 'top',
        'text-offset': [0, 0.7],
        'text-max-width': 7,
        'text-optional': true,
      },
      paint: labelPaint(C.peak),
    },
    {
      id: 'park-name',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'park',
      minzoom: 8,
      maxzoom: 13,
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['has', 'name']],
      layout: { 'text-field': NAME, 'text-font': ITALIC, 'text-size': 12, 'text-max-width': 8, 'text-letter-spacing': 0.04 },
      paint: labelPaint('#3d6f43'),
    },
    {
      id: 'place',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'hamlet']]],
      layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 13, 11], 'text-max-width': 8 },
      paint: labelPaint(C.text),
    },
  ]

  return {
    version: 8,
    glyphs: opts.glyphs,
    sources: {
      osm: { type: 'vector', tiles: [opts.tiles], minzoom: 0, maxzoom: MAP_MAX_ZOOM, attribution: opts.attribution },
      dem: { type: 'raster-dem', tiles: [opts.demTiles], encoding: 'terrarium', tileSize: 256, maxzoom: DEM_MAX_ZOOM },
      contours: { type: 'vector', tiles: [opts.contourTiles], minzoom: 11, maxzoom: 15 },
    },
    layers,
  }
}

/** The trip's tracks and waypoints are inserted beneath this layer, so map labels stay readable on top. */
export const TRACKS_BELOW = 'contour-label'

/** Contour spacing in feet at each zoom: [every line, the heavier labelled line]. */
export const CONTOUR_THRESHOLDS: Record<number, [number, number]> = {
  11: [200, 1000],
  12: [100, 500],
  13: [80, 400],
  14: [40, 200],
  15: [40, 200],
}

/** Distinct, strong colors for tracks, in the order tracks are listed. */
export const TRACK_COLORS = ['#1d4ed8', '#c026d3', '#0f766e', '#ea580c', '#111827', '#65a30d', '#be123c', '#7c3aed'] as const

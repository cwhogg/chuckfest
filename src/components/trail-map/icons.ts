import type { Map as MapLibreMap } from 'maplibre-gl'

/**
 * The few symbols the map needs, drawn here so nothing has to be downloaded for them
 * (which also means they work offline).
 */
const SIZE = 22
const RATIO = 2

function draw(paint: (ctx: CanvasRenderingContext2D, s: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE * RATIO
  const ctx = canvas.getContext('2d')!
  ctx.scale(RATIO, RATIO)
  ctx.lineJoin = 'round'
  paint(ctx, SIZE)
  return ctx.getImageData(0, 0, SIZE * RATIO, SIZE * RATIO)
}

const outline = (ctx: CanvasRenderingContext2D, fill: string) => {
  ctx.lineWidth = 2.5
  ctx.strokeStyle = '#fbfaf4'
  ctx.stroke()
  ctx.fillStyle = fill
  ctx.fill()
}

const ICONS: Record<string, (ctx: CanvasRenderingContext2D, s: number) => void> = {
  // Peak: a solid triangle.
  'cf-peak': (ctx, s) => {
    ctx.beginPath()
    ctx.moveTo(s / 2, 4)
    ctx.lineTo(s - 4, s - 5)
    ctx.lineTo(4, s - 5)
    ctx.closePath()
    outline(ctx, '#5a4028')
  },
  // Pass: an open notch between two slopes.
  'cf-pass': (ctx, s) => {
    ctx.beginPath()
    ctx.moveTo(3, 6)
    ctx.quadraticCurveTo(s / 2, s + 2, s - 3, 6)
    ctx.lineWidth = 5
    ctx.strokeStyle = '#fbfaf4'
    ctx.stroke()
    ctx.lineWidth = 2.2
    ctx.strokeStyle = '#5a4028'
    ctx.stroke()
  },
  // Camp: a tent.
  'cf-camp': (ctx, s) => {
    ctx.beginPath()
    ctx.moveTo(s / 2, 4)
    ctx.lineTo(s - 3, s - 5)
    ctx.lineTo(3, s - 5)
    ctx.closePath()
    outline(ctx, '#1f5135')
    ctx.beginPath()
    ctx.moveTo(s / 2, 11)
    ctx.lineTo(s / 2 + 3.2, s - 5)
    ctx.lineTo(s / 2 - 3.2, s - 5)
    ctx.closePath()
    ctx.fillStyle = '#fbfaf4'
    ctx.fill()
  },
  // Parking or trailhead: a square with a P.
  'cf-parking': (ctx, s) => {
    ctx.beginPath()
    ctx.roundRect(4, 4, s - 8, s - 8, 3)
    outline(ctx, '#24678a')
    ctx.fillStyle = '#fbfaf4'
    ctx.font = 'bold 11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('P', s / 2, s / 2 + 0.5)
  },
  'cf-dot': (ctx, s) => {
    ctx.beginPath()
    ctx.arc(s / 2, s / 2, 4, 0, Math.PI * 2)
    outline(ctx, '#5c5546')
  },
}

export function addMapIcons(map: MapLibreMap) {
  for (const [name, paint] of Object.entries(ICONS)) {
    if (!map.hasImage(name)) map.addImage(name, draw(paint), { pixelRatio: RATIO })
  }
}

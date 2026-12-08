// Regenerates the tent icon set in src/app (from src/app/icon.svg) and the link-preview image.
// The preview image is a night camp scene: a lit tent among pines under the wordmark. It is written
// to <outDir>/landing-og.jpg, then stored with `npx tsx scripts/upload-media.ts landing-og <file>`
// (bump the ?v= on PREVIEW_IMAGE in src/app/layout.tsx so link previews pick up the new one).
// Needs three font files in <fontsDir>: national-park-latin-800-normal.ttf, public-sans-latin-500-normal.ttf,
// public-sans-latin-600-normal.ttf (from https://cdn.jsdelivr.net/fontsource/fonts/<family>@latest/<file>).
//   node scripts/make-brand-images.mjs . <fontsDir> <outDir>
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const [projectDir, fontsDir, outDir] = process.argv.slice(2).map((p) => path.resolve(p))
const require = createRequire(path.join(projectDir, 'package.json'))
const sharp = require('sharp')
const { ImageResponse } = require('next/og')

const appDir = path.join(projectDir, 'src/app')
const iconSvg = fs.readFileSync(path.join(appDir, 'icon.svg'), 'utf8')
const png = (svg, size) => sharp(Buffer.from(svg), { density: 600 }).resize(size, size).png().toBuffer()

// --- previews of the tab icon at real sizes -------------------------------
for (const s of [16, 32, 64, 256]) fs.writeFileSync(path.join(outDir, `icon-${s}.png`), await png(iconSvg, s))

// --- favicon.ico (16, 32, 48; PNG entries) ---------------------------------
const sizes = [16, 32, 48]
const images = await Promise.all(sizes.map((s) => png(iconSvg, s)))
const header = Buffer.alloc(6)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = 6 + 16 * sizes.length
const entries = sizes.map((s, i) => {
  const e = Buffer.alloc(16)
  e.writeUInt8(s, 0)
  e.writeUInt8(s, 1)
  e.writeUInt16LE(1, 4)
  e.writeUInt16LE(32, 6)
  e.writeUInt32LE(images[i].length, 8)
  e.writeUInt32LE(offset, 12)
  offset += images[i].length
  return e
})
fs.writeFileSync(path.join(appDir, 'favicon.ico'), Buffer.concat([header, ...entries, ...images]))

// --- apple-icon.png: full-bleed square (iOS rounds the corners itself) -----
const inner = iconSvg.replace(/<svg[^>]*>/, '').replace('</svg>', '').replace(/<rect[^>]*\/>/, '')
const appleSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#0f2019"/><g transform="translate(32 33) scale(.84) translate(-32 -32)">${inner}</g></svg>`
fs.writeFileSync(path.join(appDir, 'apple-icon.png'), await png(appleSvg, 180))

// --- opengraph-image.png (1200x630) ----------------------------------------
const W = 1200
const H = 630
const pine = (x, base, h, fill) => {
  const w = h * 0.42
  const tiers = [0, 0.3, 0.58].map((t, i) => {
    const top = base - h + h * t * 0.78
    const half = (w / 2) * (0.5 + i * 0.25)
    const bottom = top + h * 0.46
    return `M${x} ${top} L${x + half} ${bottom} H${x - half}Z`
  })
  return `<path d="${tiers.join(' ')} M${x - w * 0.06} ${base - h * 0.2} h${w * 0.12} V${base} h${-w * 0.12}Z" fill="${fill}"/>`
}
const stars = [
  [612, 58, 2.2], [694, 132, 1.6], [742, 48, 1.8], [806, 104, 2.4], [858, 40, 1.5], [1012, 76, 2.2],
  [1010, 150, 1.6], [940, 52, 2], [1160, 196, 1.5], [540, 118, 1.5], [468, 44, 1.9], [1046, 26, 1.4],
  [324, 62, 1.5], [188, 34, 1.8], [84, 78, 1.4],
]
  .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f6f5f0" opacity="${0.45 + (r - 1.4) * 0.35}"/>`)
  .join('')
const s = 5.4
const tentX = 912
const tentBase = 566
const scene = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0b1812"/><stop offset=".6" stop-color="#16382a"/><stop offset="1" stop-color="#2c5f44"/>
  </linearGradient>
  <radialGradient id="glow" cx="${tentX}" cy="${tentBase - 110}" r="430" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#f2b01e" stop-opacity=".34"/><stop offset=".4" stop-color="#f2b01e" stop-opacity=".1"/><stop offset="1" stop-color="#f2b01e" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="camp" cx="${tentX}" cy="${tentBase}" r="330" gradientUnits="userSpaceOnUse" gradientTransform="translate(0 ${tentBase * 0.72}) scale(1 .28)">
    <stop offset="0" stop-color="#f2b01e" stop-opacity=".42"/><stop offset="1" stop-color="#f2b01e" stop-opacity="0"/>
  </radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#sky)"/>
<rect width="${W}" height="${H}" fill="url(#glow)"/>
${stars}
<path d="M0 448 92 414 168 432 262 392 338 420 432 380 520 412 604 366 676 396 762 286 832 340 902 300 980 348 1062 270 1130 318 1200 284V${H}H0Z" fill="#2c5f44"/>
<path d="M0 492 112 450 208 478 332 420 442 468 560 410 662 462 782 392 884 448 1002 380 1102 438 1200 398V${H}H0Z" fill="#1c4530"/>
<path d="M0 560C200 536 420 572 640 550 860 528 1040 556 1200 540V${H}H0Z" fill="#0f2019"/>
<rect width="${W}" height="${H}" fill="url(#camp)"/>
${pine(706, 566, 214, '#0f2019')}${pine(770, 562, 138, '#0f2019')}${pine(642, 568, 104, '#0f2019')}${pine(1098, 562, 176, '#0f2019')}${pine(1152, 566, 112, '#0f2019')}
<mask id="moon"><circle cx="1042" cy="118" r="44" fill="#fff"/><circle cx="1062" cy="103" r="40" fill="#000"/></mask>
<rect x="990" y="66" width="104" height="104" fill="#fbecc2" mask="url(#moon)"/>
<g transform="translate(${tentX - 32 * s} ${tentBase - 49 * s}) scale(${s})">
  <path d="M32 15 27.8 8M32 15l4.2-7" fill="none" stroke="#f6f5f0" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M32 15 53 49H11Z" fill="#f6f5f0" stroke="#f6f5f0" stroke-width="2.2" stroke-linejoin="round"/>
  <path d="M32 26 42 49H22Z" fill="#0f2019"/>
  <path d="M32 26 27 49H22Z" fill="#f2b01e" opacity=".9"/>
</g>
</svg>`
const sceneBuf = await sharp(Buffer.from(scene)).png().toBuffer()

const font = (file) => fs.readFileSync(path.join(fontsDir, file))
const el = (type, style, children) => ({ type, props: { style, children } })
const text = new ImageResponse(
  el('div', { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', padding: '92px 0 0 84px' }, [
    el('div', { fontFamily: 'Public Sans', fontWeight: 600, fontSize: 26, color: '#f2b01e' }, 'Est. 2020 in the Sierra Nevada'),
    el('div', { fontFamily: 'National Park', fontWeight: 800, fontSize: 150, lineHeight: 1, letterSpacing: '-0.025em', color: '#fdfdfb', marginTop: 10 }, 'Chuckfest'),
    el('div', { fontFamily: 'Public Sans', fontWeight: 500, fontSize: 38, color: '#d9ddd6', marginTop: 18 }, 'The annual backpacking trip'),
  ]),
  {
    width: W,
    height: H,
    fonts: [
      { name: 'National Park', data: font('national-park-latin-800-normal.ttf'), weight: 800, style: 'normal' },
      { name: 'Public Sans', data: font('public-sans-latin-500-normal.ttf'), weight: 500, style: 'normal' },
      { name: 'Public Sans', data: font('public-sans-latin-600-normal.ttf'), weight: 600, style: 'normal' },
    ],
  },
)
const textBuf = Buffer.from(await text.arrayBuffer())
const og = await sharp(sceneBuf)
  .composite([{ input: textBuf }])
  .jpeg({ quality: 86, mozjpeg: true })
  .toBuffer()
fs.writeFileSync(path.join(outDir, 'landing-og.jpg'), og)

// contact sheet of the small sizes on light and dark tab backgrounds
const sheet = await sharp({ create: { width: 420, height: 120, channels: 4, background: '#ffffff' } })
  .composite([
    { input: await sharp({ create: { width: 210, height: 120, channels: 4, background: '#202124' } }).png().toBuffer(), left: 210, top: 0 },
    ...[0, 210].flatMap((x) => [
      { input: path.join(outDir, 'icon-16.png'), left: x + 20, top: 52 },
      { input: path.join(outDir, 'icon-32.png'), left: x + 56, top: 44 },
      { input: path.join(outDir, 'icon-64.png'), left: x + 110, top: 28 },
    ]),
  ])
  .png()
  .toBuffer()
fs.writeFileSync(path.join(outDir, 'icon-sheet.png'), await sharp(sheet).resize(1260, 360, { kernel: 'nearest' }).png().toBuffer())
console.log('ok', { favicon: fs.statSync(path.join(appDir, 'favicon.ico')).size, apple: fs.statSync(path.join(appDir, 'apple-icon.png')).size, og: og.length })

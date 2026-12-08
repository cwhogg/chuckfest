// Regenerates the tent icon set and the link-preview image in src/app from src/app/icon.svg.
// Needs three font files in <fontsDir>: fraunces-latin-600-normal.ttf, inter-latin-500-normal.ttf,
// inter-latin-600-normal.ttf (from https://cdn.jsdelivr.net/fontsource/fonts/<family>@latest/<file>).
//   node scripts/make-brand-images.mjs . <fontsDir> <previewDir>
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
const appleSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#2f5d3a"/><g transform="translate(32 33) scale(.84) translate(-32 -32)">${inner}</g></svg>`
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
  .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#faf6f0" opacity="${0.45 + (r - 1.4) * 0.35}"/>`)
  .join('')
const s = 3.5
const tentX = 700
const tentBase = 558
const k = 1.06
const chuck = `<g transform="translate(${1004 - 200 * k} ${H - 462 * k}) scale(${k})">
  <path d="M22 470C22 394 84 362 152 344L200 372 248 344C316 362 378 394 378 470Z" fill="#cdd6dc"/>
  <path d="M160 276H240V350L200 424 160 350Z" fill="#d99d80"/>
  <ellipse cx="200" cy="322" rx="46" ry="16" fill="#c4866b" opacity=".65"/>
  <path d="M160 326 122 360 168 424 199 396 166 352Z" fill="#e6ecf0"/>
  <path d="M240 326 278 360 232 424 201 396 234 352Z" fill="#e6ecf0"/>
  <path d="M200 398V470" fill="none" stroke="#b3bfc7" stroke-width="3"/>
  <circle cx="200" cy="442" r="4.5" fill="#b3bfc7"/>
  <ellipse cx="109" cy="206" rx="15" ry="25" fill="#e0a384"/><ellipse cx="291" cy="206" rx="15" ry="25" fill="#e0a384"/>
  <ellipse cx="110" cy="207" rx="7" ry="14" fill="#c98a6e" opacity=".6"/><ellipse cx="290" cy="207" rx="7" ry="14" fill="#c98a6e" opacity=".6"/>
  <path d="M200 56C270 56 296 110 295 172 295 202 291 234 281 264 268 302 236 328 200 328 164 328 132 302 119 264 109 234 105 202 105 172 104 110 130 56 200 56Z" fill="#ecb796"/>
  <path d="M108 148C105 166 106 184 110 198 117 186 119 166 118 150ZM292 148C295 166 294 184 290 198 283 186 281 166 282 150Z" fill="#b9a18c" opacity=".42"/>
  <ellipse cx="166" cy="102" rx="42" ry="17" transform="rotate(-24 166 102)" fill="#f9dcc8" opacity=".8"/>
  <circle cx="141" cy="238" r="23" fill="#e38872" opacity=".33"/><circle cx="259" cy="238" r="23" fill="#e38872" opacity=".33"/>
  <path d="M149 248C160 238 180 241 200 241 220 241 240 238 251 248 258 282 240 323 200 325 160 323 142 282 149 248Z" fill="#d2bcab" opacity=".7"/>
  <path d="M146 171Q163 159 182 169M218 169Q237 159 254 171" fill="none" stroke="#a5846a" stroke-width="6" stroke-linecap="round"/>
  <ellipse cx="165" cy="191" rx="8" ry="8.5" fill="#33291f"/><ellipse cx="235" cy="191" rx="8" ry="8.5" fill="#33291f"/>
  <circle cx="168" cy="188" r="2.6" fill="#fffdf9"/><circle cx="238" cy="188" r="2.6" fill="#fffdf9"/>
  <path d="M150 205Q165 211 180 205M220 205Q235 211 250 205" fill="none" stroke="#d6957a" stroke-width="3" stroke-linecap="round"/>
  <path d="M200 196C196 212 184 220 186 229 189 239 211 239 214 229 216 220 204 212 200 196Z" fill="#df9f80"/>
  <path d="M157 253Q200 264 243 253 238 290 200 290 162 290 157 253Z" fill="#6e2a20"/>
  <path d="M162 255Q200 266 238 255 234 281 200 282 166 281 162 255Z" fill="#fffdf9"/>
  <path d="M170 233Q154 249 156 265M230 233Q246 249 244 265" fill="none" stroke="#c98a70" stroke-width="3" stroke-linecap="round"/>
</g>`
const scene = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#12241a"/><stop offset=".6" stop-color="#244a31"/><stop offset="1" stop-color="#3a6b47"/>
  </linearGradient>
  <radialGradient id="glow" cx="1116" cy="132" r="330" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#e3bf4d" stop-opacity=".5"/><stop offset=".35" stop-color="#c9a227" stop-opacity=".17"/><stop offset="1" stop-color="#c9a227" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="camp" cx="${tentX}" cy="${tentBase}" r="220" gradientUnits="userSpaceOnUse" gradientTransform="translate(0 ${tentBase * 0.72}) scale(1 .28)">
    <stop offset="0" stop-color="#e3bf4d" stop-opacity=".42"/><stop offset="1" stop-color="#e3bf4d" stop-opacity="0"/>
  </radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#sky)"/>
<rect width="${W}" height="${H}" fill="url(#glow)"/>
${stars}
<circle cx="1116" cy="132" r="52" fill="#e9c95a"/>
<path d="M0 448 92 414 168 432 262 392 338 420 432 380 520 412 604 366 676 396 762 286 832 340 902 300 980 348 1062 270 1130 318 1200 284V${H}H0Z" fill="#3a6b47"/>
<path d="M0 492 112 450 208 478 332 420 442 468 560 410 662 462 782 392 884 448 1002 380 1102 438 1200 398V${H}H0Z" fill="#284f33"/>
<path d="M0 560C200 536 420 572 640 550 860 528 1040 556 1200 540V${H}H0Z" fill="#14291c"/>
<rect width="${W}" height="${H}" fill="url(#camp)"/>
${pine(574, 558, 132, '#14291c')}${pine(616, 556, 90, '#14291c')}${pine(808, 552, 108, '#14291c')}${pine(1184, 546, 150, '#14291c')}
<g transform="translate(${tentX - 32 * s} ${tentBase - 49 * s}) scale(${s})">
  <path d="M32 15 27.8 8M32 15l4.2-7" fill="none" stroke="#faf6f0" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M32 15 53 49H11Z" fill="#faf6f0" stroke="#faf6f0" stroke-width="2.2" stroke-linejoin="round"/>
  <path d="M32 26 42 49H22Z" fill="#14291c"/>
  <path d="M32 26 27 49H22Z" fill="#e3bf4d" opacity=".9"/>
</g>
${chuck}
</svg>`
const sceneBuf = await sharp(Buffer.from(scene)).png().toBuffer()

const font = (file) => fs.readFileSync(path.join(fontsDir, file))
const el = (type, style, children) => ({ type, props: { style, children } })
const text = new ImageResponse(
  el('div', { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', padding: '84px 0 0 84px' }, [
    el('div', { fontFamily: 'Inter', fontWeight: 600, fontSize: 24, letterSpacing: '0.18em', color: '#e3bf4d' }, 'EST. 2020'),
    el('div', { fontFamily: 'Fraunces', fontWeight: 600, fontSize: 148, lineHeight: 1, letterSpacing: '-0.02em', color: '#fffdf9', marginTop: 14 }, 'ChuckFest'),
    el('div', { fontFamily: 'Inter', fontWeight: 500, fontSize: 38, color: '#e8dcc8', marginTop: 22 }, 'The annual backpacking trip'),
  ]),
  {
    width: W,
    height: H,
    fonts: [
      { name: 'Fraunces', data: font('fraunces-latin-600-normal.ttf'), weight: 600, style: 'normal' },
      { name: 'Inter', data: font('inter-latin-500-normal.ttf'), weight: 500, style: 'normal' },
      { name: 'Inter', data: font('inter-latin-600-normal.ttf'), weight: 600, style: 'normal' },
    ],
  },
)
const textBuf = Buffer.from(await text.arrayBuffer())
const og = await sharp(sceneBuf)
  .composite([{ input: textBuf }])
  .png({ compressionLevel: 9, palette: false })
  .toBuffer()
fs.writeFileSync(path.join(appDir, 'opengraph-image.png'), og)
fs.writeFileSync(path.join(outDir, 'og-preview.png'), og)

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

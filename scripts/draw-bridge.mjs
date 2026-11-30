#!/usr/bin/env node
// Draws docs/bridge.svg, the README picture: the whole Malabadi Bridge seen from afar, coding
// tools on one bank and DeepSeek Harness on the other. Plain Node, no dependencies.
// Emblems are the unmodified favicons in docs/logos: claude.ai, openai.com (the Codex page
// uses it), opencode.ai and dsh web's own favicon.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs')

const W = 1200
const H = 500
const WATER = 380
const LEFT_END = 150
const RIGHT_END = 1060
const TOWER = { left: 605, right: 635, top: 92 }
const BIG = pointedArch({ left: 300, right: 600, rise: 190, ring: 20 })
const SMALL = pointedArch({ left: 700, right: 810, rise: 64, ring: 14 })
const TINY = pointedArch({ left: 880, right: 940, rise: 36, ring: 10 })
const STONE = { joint: '#b5a07b', tints: ['#dccdab', '#d5c49f', '#e1d3b3', '#cfbd96'], coping: '#ebe0c7', ring: '#e4d7b9' }
const LEFT_BANK = [[-10, 282], [50, 288], [110, 294], [150, 299], [190, 318], [230, 346], [262, 372], [282, 392]]
const RIGHT_BANK = [[956, 392], [990, 344], [1030, 292], [1060, 252], [1120, 238], [1210, 228]]

const random = mulberry32(1147) // the year the bridge was finished
const f = (n) => Math.round(n * 10) / 10

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// The deck climbs steeply from the left bank, runs level over the big arch, then slopes down to the right bank.
function deckY(x) {
  if (x <= 470) return 150 + 148 * ((470 - x) / (470 - LEFT_END)) ** 1.5
  if (x <= TOWER.left) return 150
  if (x <= 760) return 142
  return 142 + 108 * ((x - 760) / (RIGHT_END - 760)) ** 1.4
}

// Two-centred arch springing from the water line: each side is a circle arc of radius r.
function pointedArch({ left, right, rise, ring }) {
  const half = (right - left) / 2
  const r = (rise * rise + half * half) / (2 * half)
  return { left, right, rise, ring, r, mid: left + half, leftCentre: left + r }
}

function archCurve(arch, offset) {
  const R = arch.r + offset
  const apexY = WATER - Math.sqrt(R * R - (arch.mid - arch.leftCentre) ** 2)
  return { R, apexY, d: `M${f(arch.left - offset)} ${WATER}A${f(R)} ${f(R)} 0 0 1 ${f(arch.mid)} ${f(apexY)}A${f(R)} ${f(R)} 0 0 1 ${f(arch.right + offset)} ${WATER}` }
}

function archOpening(arch) {
  return `${archCurve(arch, 0).d}L${arch.right} ${WATER + 40}L${arch.left} ${WATER + 40}Z`
}

function archRing(arch) {
  const inner = archCurve(arch, 0)
  const outer = archCurve(arch, arch.ring)
  const r = f(arch.r)
  const ring = `${outer.d}L${arch.right} ${WATER}A${r} ${r} 0 0 0 ${f(arch.mid)} ${f(inner.apexY)}A${r} ${r} 0 0 0 ${arch.left} ${WATER}Z`
  // Left side runs from the springing (angle π) up to the apex, which atan2 returns as a negative angle.
  const apexAngle = Math.atan2(inner.apexY - WATER, arch.mid - arch.leftCentre) + 2 * Math.PI
  const count = Math.round((arch.r * (apexAngle - Math.PI)) / 11)
  let joints = ''
  for (let i = 1; i < count; i++) {
    const a = Math.PI + (apexAngle - Math.PI) * (i / count)
    const [x1, y1] = [arch.leftCentre + arch.r * Math.cos(a), WATER + arch.r * Math.sin(a)]
    const [x2, y2] = [arch.leftCentre + outer.R * Math.cos(a), WATER + outer.R * Math.sin(a)]
    joints += `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}M${f(2 * arch.mid - x1)} ${f(y1)}L${f(2 * arch.mid - x2)} ${f(y2)}`
  }
  return `<path d="${ring}" fill="${STONE.ring}"/>
<path d="${joints}" stroke="${STONE.joint}" stroke-width="1"/>
<path d="${inner.d}" stroke="#7d6a4a" stroke-width="5" stroke-opacity=".3"/>
<path d="${outer.d}" stroke="#9c875f" stroke-width="1.8"/>`
}

function deckLine(from, to) {
  const points = []
  for (let x = from; x < to; x += 5) points.push(`${x} ${f(deckY(x))}`)
  points.push(`${to} ${f(deckY(to))}`)
  return points.join('L')
}

function bodyOutline() {
  return `M${deckLine(LEFT_END, TOWER.left)}L${TOWER.left} ${TOWER.top}L${TOWER.right} ${TOWER.top}L${deckLine(TOWER.right, RIGHT_END)}L${RIGHT_END} ${WATER}L${LEFT_END} ${WATER}Z`
}

function ashlar() {
  const paths = STONE.tints.map(() => '')
  const row = 10
  for (let y = TOWER.top - 2; y < WATER; y += row) {
    for (let x = LEFT_END - random() * 20; x < RIGHT_END; ) {
      const w = 16 + random() * 14
      const tint = Math.floor(random() * STONE.tints.length)
      paths[tint] += `M${f(x + 0.7)} ${y + 0.7}h${f(w - 1.4)}v${row - 1.4}h${f(1.4 - w)}z`
      x += w
    }
  }
  return paths.map((d, i) => `<path d="${d}" fill="${STONE.tints[i]}"/>`).join('\n')
}

function cutwater() {
  const [l, r, mid, top, peak] = [590, 650, 620, 300, 276]
  let bushes = ''
  for (let i = 0; i < 12; i++) {
    const x = mid + (random() - 0.5) * 52
    const y = peak + 4 + Math.abs(x - mid) * 0.8 - random() * 7
    bushes += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(3.5 + random() * 4)}" fill="${['#6d8b3c', '#7e9c48', '#5c7a33'][i % 3]}"/>`
  }
  return `<path d="M${l} ${WATER}V${top}L${mid} ${peak}V${WATER}Z" fill="#d3c29c"/>
<path d="M${mid} ${WATER}V${peak}L${r} ${top}V${WATER}Z" fill="#b8a47c"/>
<path d="M${l} ${top + 26}H${r}M${l} ${top + 52}H${r}" stroke="${STONE.joint}" stroke-width="1"/>
${bushes}`
}

function bridge() {
  return `<g id="bridge">
<g mask="url(#body)">
<rect width="${W}" height="${H}" fill="${STONE.joint}"/>
${ashlar()}
<rect x="${TOWER.left}" y="${TOWER.top}" width="${TOWER.right - TOWER.left}" height="${WATER - TOWER.top}" fill="#fff" fill-opacity=".08"/>
<rect x="${TOWER.right}" y="${TOWER.top}" width="6" height="${WATER - TOWER.top}" fill="#000" fill-opacity=".1"/>
${[BIG, SMALL, TINY].map(archRing).join('\n')}
<rect width="${W}" height="${H}" fill="url(#shade)"/>
<path d="M${deckLine(LEFT_END, TOWER.left)}M${deckLine(TOWER.right, RIGHT_END)}" stroke="${STONE.coping}" stroke-width="7"/>
<rect x="${TOWER.left - 3}" y="${TOWER.top}" width="${TOWER.right - TOWER.left + 6}" height="5" fill="${STONE.coping}"/>
<path d="M548 196h6v12h-6zM858 230h5v11h-5zM690 200h5v11h-5z" fill="#4a3c28"/>
</g>
${cutwater()}
</g>`
}

function backdrop() {
  return `<rect width="${W}" height="${H}" fill="url(#sky)"/>
<g filter="url(#soft)" fill="#fff" fill-opacity=".85">
<ellipse cx="170" cy="80" rx="130" ry="18"/><ellipse cx="270" cy="64" rx="80" ry="15"/>
<ellipse cx="760" cy="58" rx="110" ry="14"/><ellipse cx="1040" cy="110" rx="140" ry="16"/>
</g>
<path d="M0 318C120 290 230 300 340 286S560 270 700 292S960 272 1080 288S1170 280 ${W} 286V${WATER}H0Z" fill="#c7d2d6"/>
<path d="M0 352C140 336 260 346 420 336S700 322 860 340S1080 330 ${W} 342V${WATER}H0Z" fill="#d4c4a0"/>`
}

function river() {
  let ripples = ''
  for (let i = 0; i < 52; i++) {
    const x = random() * W
    const y = WATER + 6 + random() * (H - WATER - 8)
    ripples += `M${f(x)} ${f(y)}h${f(16 + random() * 60)}`
  }
  return `<rect y="${WATER}" width="${W}" height="${H - WATER}" fill="url(#water)"/>
<g clip-path="url(#below)" opacity=".28"><use href="#bridge" transform="matrix(1 0 0 -1 0 ${2 * WATER})"/></g>
<path d="${ripples}" stroke="#e8f4f0" stroke-opacity=".35" stroke-width="1.2" stroke-linecap="round"/>`
}

function bank(top, bottomX, strataStep) {
  const edge = top.map(([x, y]) => `${x} ${y}`).join('L')
  const outline = `M${edge}L${bottomX} ${H}L${top[0][0]} ${H}Z`
  const strata = [1, 2, 3, 4].map((k) => `M${top.map(([x, y]) => `${x} ${y + k * strataStep}`).join('L')}`).join('')
  const grass = top.filter(([, y]) => y < 330).map(([x, y]) => `${x} ${y}`).join('L')
  return `<path d="${outline}" fill="url(#earth)"/>
<path d="${strata}" clip-path="url(#clip-${top[0][0]})" stroke="#a88f62" stroke-opacity=".55" stroke-width="1.6"/>
<clipPath id="clip-${top[0][0]}"><path d="${outline}"/></clipPath>
<path d="M${grass}" stroke="#7d9a4b" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`
}

function rocks() {
  return [
    [[574, 392], [584, 380], [616, 374], [650, 380], [660, 392]],
    [[930, 510], [940, 440], [975, 420], [1020, 418], [1040, 440], [1048, 510]],
    [[1030, 510], [1044, 452], [1090, 430], [1150, 428], [1190, 446], [1210, 510]],
  ].map((p) => `<path d="M${p.map(([x, y]) => `${x} ${y}`).join('L')}Z" fill="url(#rock)" stroke="url(#rock)" stroke-width="10" stroke-linejoin="round"/>`).join('\n')
}

const logo = (name) => [...readFileSync(join(DOCS, 'logos', `${name}.svg`), 'utf8').matchAll(/\sd="([^"]+)"/g)].map((m) => m[1])

// Each emblem keeps its own shape and colours; size is the badge's side in pixels.
const EMBLEMS = {
  claude: (s) => `<circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}" fill="#FAF9F5" stroke="#000" stroke-opacity=".12"/>
<svg x="${f(s * 0.17)}" y="${f(s * 0.17)}" width="${f(s * 0.66)}" height="${f(s * 0.66)}" viewBox="0 0 248 248"><path d="${logo('claude')[0]}" fill="#D97757"/></svg>`,
  codex: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 180 180"><circle cx="90" cy="90" r="90" fill="#fff" stroke="#000" stroke-opacity=".12" stroke-width="3"/><path d="${logo('codex')[0]}" fill="#000"/></svg>`,
  opencode: (s) => {
    const [inner, outer] = logo('opencode')
    return `<svg width="${s}" height="${s}" viewBox="0 0 512 512"><rect width="512" height="512" fill="#131010"/><path d="${inner}" fill="#5A5858"/><path d="${outer}" fill="#fff" fill-rule="evenodd"/></svg>`
  },
  dsh: (s) => `<rect width="${s}" height="${s}" rx="${f(s * 0.22)}" fill="#F4F4F2" stroke="#000" stroke-opacity=".12"/>
<svg x="${f(s * 0.12)}" y="${f(s * 0.12)}" width="${f(s * 0.76)}" height="${f(s * 0.76)}" viewBox="0 0 50 50"><path d="${logo('dsh')[0]}" fill="#000"/></svg>`,
}

// Standing on the ground at (x, ground): the badge's bottom edge touches it.
function badge(name, x, ground, size) {
  return `<g transform="translate(${f(x - size / 2)} ${f(ground - size - 2)})" filter="url(#lift)">${EMBLEMS[name](size)}</g>`
}

function racer(name, x, ground, trail) {
  const size = 52
  const tail = x - size / 2 - 6
  const top = ground - size
  return `<path d="M${f(tail)} ${f(top + 14)}h-16M${f(tail)} ${f(top + 26)}h-26M${f(tail)} ${f(top + 38)}h-18" stroke="${trail}" stroke-opacity=".55" stroke-width="3" stroke-linecap="round"/>
${badge(name, x, ground, size)}`
}

function groundY(points, x) {
  const i = points.findIndex(([px]) => px >= x)
  const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]]
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
}

function tools() {
  return [
    racer('opencode', 48, groundY(LEFT_BANK, 48), '#5A5858'),
    racer('codex', 130, groundY(LEFT_BANK, 130), '#555'),
    racer('claude', 214, deckY(214), '#D97757'),
  ].join('\n')
}

function harness() {
  const x = 1104
  const ground = groundY(RIGHT_BANK, x)
  const pole = x + 48
  return `<circle cx="${x}" cy="${f(ground - 40)}" r="70" fill="url(#halo)"/>
<path d="M${pole} ${f(groundY(RIGHT_BANK, pole))}V${f(ground - 92)}" stroke="#5b4a32" stroke-width="2.5"/>
<path d="M${pole + 1} ${f(ground - 92)}q9 -4 17 0t17 0v20q-9 -4 -17 0t-17 0Z" fill="url(#check)" stroke="#333" stroke-width="1"/>
${badge('dsh', x, ground, 74)}`
}

function defs() {
  return `<defs>
<clipPath id="frame"><rect width="${W}" height="${H}" rx="18"/></clipPath>
<clipPath id="below"><rect y="${WATER}" width="${W}" height="${H - WATER}"/></clipPath>
<mask id="body"><path d="${bodyOutline()}" fill="#fff"/><path d="${[BIG, SMALL, TINY].map(archOpening).join('')}" fill="#000"/></mask>
<linearGradient id="sky" x2="0" y2="1"><stop offset="0" stop-color="#b7d4ec"/><stop offset="1" stop-color="#eef4f7"/></linearGradient>
<linearGradient id="water" x2="0" y2="1"><stop offset="0" stop-color="#6aa79a"/><stop offset="1" stop-color="#2f6f66"/></linearGradient>
<linearGradient id="shade" gradientUnits="userSpaceOnUse" x1="0" y1="${TOWER.top}" x2="0" y2="${WATER}"><stop offset="0" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#3c2a0a" stop-opacity=".22"/></linearGradient>
<linearGradient id="earth" x2="0" y2="1"><stop offset="0" stop-color="#d6c39a"/><stop offset="1" stop-color="#ad9568"/></linearGradient>
<linearGradient id="rock" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#dcd2bb"/><stop offset="1" stop-color="#998c72"/></linearGradient>
<radialGradient id="halo"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<pattern id="check" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#fff"/><path d="M0 0h5v5H0zM5 5h5v5H5z" fill="#222"/></pattern>
<filter id="soft" x="-30%" y="-100%" width="160%" height="300%"><feGaussianBlur stdDeviation="7"/></filter>
<filter id="lift" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dy="2" stdDeviation="2" flood-color="#3b2a12" flood-opacity=".35"/></filter>
</defs>`
}

assert.ok(Math.abs(deckY(RIGHT_END) - groundY(RIGHT_BANK, RIGHT_END)) < 4, 'the deck must land on the right bank')
assert.ok(Math.abs(deckY(LEFT_END) - groundY(LEFT_BANK, LEFT_END)) < 4, 'the deck must start on the left bank')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" fill="none">
<title>Claude Code, Codex and OpenCode cross the Malabadi Bridge to DeepSeek Harness</title>
${defs()}
<g clip-path="url(#frame)">
${backdrop()}
${river()}
${bridge()}
${bank(LEFT_BANK, 290, 22)}
${bank(RIGHT_BANK, 940, 22)}
${rocks()}
${tools()}
${harness()}
</g>
</svg>
`

writeFileSync(join(DOCS, 'bridge.svg'), svg)
console.log(`wrote docs/bridge.svg (${Math.round(svg.length / 1024)} KB)`)

#!/usr/bin/env node
/**
 * Draws docs/bridge.svg, the README illustration: Sultans & Nobles (OpenCode, Claude, Codex)
 * on the left stone terrace send sealed messages by Horse, Bird and Wolf across the stone
 * bridge to DeepSeek Harness Soldiers, Craftsman & Worker on the right.
 *
 * Uses the unmodified official SVG logos in docs/logos/. Plain Node, zero dependencies:
 *   node scripts/draw-bridge.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs')
const REPO_LOGOS = join(DOCS, 'logos')
const OUT_SVG = join(DOCS, 'bridge.svg')

const W = 2000
const H = 1194

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(2026)
const f = (n) => Math.round(n * 10) / 10
const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min

function readLogoPaths(name) {
  const raw = readFileSync(join(REPO_LOGOS, `${name}.svg`), 'utf8')
  return [...raw.matchAll(/\sd="([^"]+)"/g)].map((m) => m[1])
}

const LOGOS = {
  opencode: readLogoPaths('opencode'), // [inner #5A5858, outer #fff evenodd] in 512x512
  claude: readLogoPaths('claude')[0], // #D97757 starburst in 248x248
  codex: readLogoPaths('codex')[0], // Codex/OpenAI knot in 180x180
  dsh: readLogoPaths('dsh')[0], // DeepSeek whale in 50x50
}

// Inline logo placement helpers (exact unmodified vector paths!)
function placeOpenCode(cx, cy, size, darkBg = true) {
  const s = size / 512
  const x = cx - size / 2
  const y = cy - size / 2
  return (
    (darkBg
      ? `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(size * 0.62)}" fill="#1b1815" stroke="#d9bc82" stroke-width="2"/>`
      : '') +
    `<g transform="translate(${f(x)},${f(y)}) scale(${s.toFixed(5)})">` +
    `<path d="${LOGOS.opencode[0]}" fill="#787470"/>` +
    `<path d="${LOGOS.opencode[1]}" fill="#ffffff" fill-rule="evenodd"/>` +
    `</g>`
  )
}

function placeClaude(cx, cy, size, withDisk = false, color = '#D97757') {
  const s = size / 248
  const x = cx - size / 2
  const y = cy - size / 2
  return (
    (withDisk
      ? `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(size * 0.66)}" fill="#faf5ea" stroke="#b98e52" stroke-width="2"/>`
      : '') +
    `<g transform="translate(${f(x)},${f(y)}) scale(${s.toFixed(5)})">` +
    `<path d="${LOGOS.claude}" fill="${color}"/>` +
    `</g>`
  )
}

function placeCodex(cx, cy, size, withDisk = false, color = '#22201d') {
  const s = size / 180
  const x = cx - size / 2
  const y = cy - size / 2
  return (
    (withDisk
      ? `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(size * 0.62)}" fill="#f8f3e8" stroke="#8e7a5e" stroke-width="2"/>`
      : '') +
    `<g transform="translate(${f(x)},${f(y)}) scale(${s.toFixed(5)})">` +
    `<path d="${LOGOS.codex}" fill="${color}"/>` +
    `</g>`
  )
}

function placeDeepSeek(cx, cy, size, color = '#1d445d') {
  const s = size / 50
  const x = cx - size / 2
  const y = cy - size / 2
  return (
    `<g transform="translate(${f(x)},${f(y)}) scale(${s.toFixed(5)})">` +
    `<path d="${LOGOS.dsh}" fill="${color}"/>` +
    `</g>`
  )
}

// ---------------------------------------------------------------------------
// Landscape helpers
// ---------------------------------------------------------------------------
function pineTree(cx, by, h, w, fill, highlight = null) {
  const parts = [
    `<rect x="${f(cx - w * 0.07)}" y="${f(by - h * 0.18)}" width="${f(w * 0.14)}" height="${f(h * 0.22)}" fill="#524036"/>`,
  ]
  for (let i = 0; i < 3; i++) {
    const t0 = i / 3
    const t1 = (i + 1.2) / 3
    const yTop = by - h * (1 - t0 * 0.62)
    const yBot = by - h * (1 - Math.min(1, t1) * 0.85)
    const hw = w * (0.28 + t0 * 0.24)
    parts.push(
      `<polygon points="${f(cx)},${f(yTop)} ${f(cx - hw)},${f(yBot)} ${f(cx + hw)},${f(yBot)}" fill="${fill}"/>`
    )
    if (highlight) {
      parts.push(
        `<polygon points="${f(cx)},${f(yTop)} ${f(cx - hw)},${f(yBot)} ${f(cx)},${f(yBot)}" fill="${highlight}" opacity="0.26"/>`
      )
    }
  }
  return parts.join('')
}

function roundTree(cx, by, r, trunkH, fill, shadowFill, hiFill) {
  const tx = cx - r * 0.11
  return (
    `<rect x="${f(tx)}" y="${f(by - trunkH)}" width="${f(r * 0.22)}" height="${f(trunkH + 12)}" rx="4" fill="#5c473e"/>` +
    `<path d="M ${f(cx)} ${f(by - trunkH)} L ${f(cx - r * 0.32)} ${f(by - trunkH - r * 0.38)} M ${f(cx)} ${f(by - trunkH)} L ${f(cx + r * 0.3)} ${f(by - trunkH - r * 0.3)}" stroke="#5c473e" stroke-width="${f(Math.max(2, r * 0.08))}" stroke-linecap="round"/>` +
    `<ellipse cx="${f(cx)}" cy="${f(by - trunkH - r * 0.58)}" rx="${f(r * 0.92)}" ry="${f(r * 0.98)}" fill="${fill}"/>` +
    `<ellipse cx="${f(cx + r * 0.24)}" cy="${f(by - trunkH - r * 0.42)}" rx="${f(r * 0.64)}" ry="${f(r * 0.68)}" fill="${shadowFill}" opacity="0.45"/>` +
    `<ellipse cx="${f(cx - r * 0.28)}" cy="${f(by - trunkH - r * 0.88)}" rx="${f(r * 0.48)}" ry="${f(r * 0.46)}" fill="${hiFill}" opacity="0.42"/>` +
    `<ellipse cx="${f(cx + r * 0.48)}" cy="${f(by - trunkH - r * 0.7)}" rx="${f(r * 0.4)}" ry="${f(r * 0.38)}" fill="${fill}"/>` +
    `<ellipse cx="${f(cx - r * 0.5)}" cy="${f(by - trunkH - r * 0.45)}" rx="${f(r * 0.42)}" ry="${f(r * 0.36)}" fill="${shadowFill}" opacity="0.5"/>`
  )
}

function stonePier(xTop, xBotL, xBotR, yTop, yBot) {
  const wTop = 48
  const out = [
    `<polygon points="${xTop},${yTop} ${xTop + wTop},${yTop} ${xBotR},${yBot} ${xBotL},${yBot}" fill="url(#stonePierGrad)" stroke="#4f483e" stroke-width="2"/>`,
    `<polygon points="${xTop - 6},${yTop - 12} ${xTop + wTop + 6},${yTop - 12} ${xTop + wTop + 4},${yTop + 4} ${xTop - 4},${yTop + 4}" fill="#d1c8b8" stroke="#4f483e" stroke-width="1.6"/>`,
  ]
  for (let y = yTop + 22; y < yBot; y += 22) {
    const t = (y - yTop) / (yBot - yTop)
    const lx = xTop + (xBotL - xTop) * t
    const rx = xTop + wTop + (xBotR - (xTop + wTop)) * t
    out.push(`<line x1="${f(lx)}" y1="${y}" x2="${f(rx)}" y2="${y}" stroke="#6b6255" stroke-width="1.1"/>`)
  }
  return out.join('')
}

function brassPin(cx, cy, r = 9) {
  return (
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#brassGrad)" stroke="#4c3e2b" stroke-width="1.9"/>` +
    `<circle cx="${f(cx - 2)}" cy="${f(cy - 2)}" r="${f(r * 0.32)}" fill="#f8ecd0" opacity="0.78"/>`
  )
}

function gearPath(cx, cy, rOuter = 11, rInner = 8, teeth = 8) {
  const pts = []
  for (let i = 0; i < teeth * 2; i++) {
    const ang = (i * Math.PI) / teeth
    const r = i % 2 === 0 ? rOuter : rInner
    pts.push(`${f(cx + r * Math.cos(ang))},${f(cy + r * Math.sin(ang))}`)
  }
  return pts.join(' ')
}

// Roadway y height along the bridge deck (walking surface where horse & wolf run!)
function roadY(x) {
  if (x <= 510) return 516
  if (x >= 1490) return 516
  const t = (x - 510) / (1490 - 510)
  return 516 - 114 * Math.sin(Math.PI * t) ** 1.35
}

// ---------------------------------------------------------------------------
// CHARACTERS — LEFT BANK: Asilzadeler & Sultan (Noble Clients!)
// Origin (0,0) = feet standing on terrace ground
// ---------------------------------------------------------------------------

// 1. Vizier / Scholar-Noble (OpenCode) — pine-slate & cream kaftan, royal turban with OpenCode crest
function drawVizierOpenCode(x, y, s = 1) {
  return `<g id="Char_Vizier_OpenCode" transform="translate(${x},${y}) scale(${s})">
    <!-- Ground shadow -->
    <ellipse cx="0" cy="4" rx="36" ry="8" fill="#2c241b" opacity="0.22"/>
    <!-- Boots -->
    <path d="M -18 -2 Q -22 -14 -8 -16 L -4 -2 Z" fill="#463326" stroke="#281e16" stroke-width="1.6"/>
    <path d="M 6 -2 Q 8 -14 20 -16 L 22 -2 Z" fill="#463326" stroke="#281e16" stroke-width="1.6"/>
    <!-- Inner cream robe -->
    <path d="M -14 -138 L 14 -138 L 28 -8 L -28 -8 Z" fill="#f3ebd8" stroke="#362c22" stroke-width="2"/>
    <!-- Outer deep sage-slate kaftan -->
    <path d="M -30 -132 L -12 -140 L -4 -10 L -38 -12 Q -42 -78 -30 -132 Z" fill="#355858" stroke="#223030" stroke-width="2"/>
    <path d="M 30 -132 L 12 -140 L 6 -10 L 38 -12 Q 42 -78 30 -132 Z" fill="#2c4b4b" stroke="#223030" stroke-width="2"/>
    <!-- Gold embroidered trim along kaftan opening -->
    <line x1="-10" y1="-136" x2="-4" y2="-10" stroke="#cfae6c" stroke-width="4"/>
    <line x1="10" y1="-136" x2="6" y2="-10" stroke="#cfae6c" stroke-width="4"/>
    <!-- Rich woven sash belt -->
    <path d="M -29 -86 Q 0 -78 29 -86 L 29 -70 Q 0 -62 -29 -70 Z" fill="#b99352" stroke="#523e21" stroke-width="1.6"/>
    <!-- Shoulders & sleeves -->
    <path d="M -28 -134 Q -48 -118 -46 -80 L -32 -78 Q -30 -106 -20 -120 Z" fill="#3d6565" stroke="#223030" stroke-width="1.8"/>
    <path d="M 28 -134 Q 48 -118 52 -88 L 36 -82 Q 30 -106 20 -120 Z" fill="#2f5252" stroke="#223030" stroke-width="1.8"/>
    <!-- Hands & rolled decree scroll in right hand -->
    <circle cx="-39" cy="-76" r="7" fill="#dfb088" stroke="#4d3726" stroke-width="1.4"/>
    <g transform="translate(46,-88) rotate(-26)">
      <rect x="-8" y="-22" width="16" height="42" rx="4" fill="#f6efe0" stroke="#5b4b38" stroke-width="1.8"/>
      <ellipse cx="0" cy="-22" rx="8" ry="3" fill="#e0d3b8" stroke="#5b4b38" stroke-width="1.4"/>
      <rect x="-9" y="-4" width="18" height="6" fill="#c06c4d"/>
    </g>
    <circle cx="44" cy="-84" r="7" fill="#dfb088" stroke="#4d3726" stroke-width="1.4"/>
    <!-- Neck & Head -->
    <rect x="-9" y="-154" width="18" height="20" rx="4" fill="#d4a077" stroke="#4d3726" stroke-width="1.4"/>
    <ellipse cx="0" cy="-168" rx="18" ry="21" fill="#e3b690" stroke="#4d3726" stroke-width="1.8"/>
    <!-- Dignified trimmed beard & mustache -->
    <path d="M -16 -165 Q -17 -144 0 -142 Q 17 -144 16 -165 Q 10 -153 0 -154 Q -10 -153 -16 -165 Z" fill="#3a322c"/>
    <circle cx="-6" cy="-170" r="2.1" fill="#2a221c"/>
    <circle cx="6" cy="-170" r="2.1" fill="#2a221c"/>
    <path d="M -9 -176 Q -5 -178 -2 -176 M 2 -176 Q 5 -178 9 -176" stroke="#3a322c" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    <!-- Tall rounded scholarly turban -->
    <path d="M -25 -180 Q -32 -214 0 -220 Q 32 -214 25 -180 Q 0 -174 -25 -180 Z" fill="#f3ebda" stroke="#4d4132" stroke-width="2"/>
    <path d="M -24 -192 Q 0 -180 24 -192" fill="none" stroke="#c8ba9d" stroke-width="2"/>
    <path d="M -21 -204 Q 0 -192 21 -204" fill="none" stroke="#c8ba9d" stroke-width="1.8"/>
    <!-- INTEGRATED OFFICIAL OPENCODE LOGO: royal chest seal medallion & small turban badge -->
    ${placeOpenCode(0, -108, 22, true)}
    ${placeOpenCode(0, -198, 17, true)}
  </g>`
}

// 2. Sultan / Padişah (Claude) — tallest centerpiece in terracotta & ivory fur-trimmed royal kaftan
function drawSultanClaude(x, y, s = 1) {
  return `<g id="Char_Sultan_Claude" transform="translate(${x},${y}) scale(${s})">
    <ellipse cx="0" cy="4" rx="44" ry="9" fill="#2c241b" opacity="0.25"/>
    <!-- Royal red-leather boots -->
    <path d="M -22 -2 Q -25 -16 -9 -18 L -5 -2 Z" fill="#6b3424" stroke="#2c1812" stroke-width="1.6"/>
    <path d="M 8 -2 Q 10 -16 25 -18 L 24 -2 Z" fill="#6b3424" stroke="#2c1812" stroke-width="1.6"/>
    <!-- Inner golden-cream robe -->
    <path d="M -18 -150 L 18 -150 L 34 -8 L -34 -8 Z" fill="#f7efe0" stroke="#3a2c20" stroke-width="2"/>
    <!-- Subtle royal geometric pattern down front -->
    <path d="M -5 -132 L 0 -122 L 5 -132 L 0 -142 Z M -5 -96 L 0 -86 L 5 -96 L 0 -106 Z M -5 -58 L 0 -48 L 5 -58 L 0 -68 Z" fill="#c99c52" opacity="0.65"/>
    <!-- Grand terracotta-rust imperial kaftan (Claude signature palette!) -->
    <path d="M -36 -144 L -15 -154 L -8 -10 L -46 -12 Q -52 -84 -36 -144 Z" fill="#c96e4c" stroke="#4d2619" stroke-width="2.2"/>
    <path d="M 36 -144 L 15 -154 L 8 -10 L 46 -12 Q 52 -84 36 -144 Z" fill="#b45c3c" stroke="#4d2619" stroke-width="2.2"/>
    <!-- Plush ivory ermine-style fur collar & lapels -->
    <path d="M -38 -144 Q -28 -160 -12 -156 L -7 -76 L -18 -74 L -24 -138 Q -34 -136 -38 -144 Z" fill="#f7f2e7" stroke="#6c5d49" stroke-width="1.8"/>
    <path d="M 38 -144 Q 28 -160 12 -156 L 7 -76 L 18 -74 L 24 -138 Q 34 -136 38 -144 Z" fill="#efe7d6" stroke="#6c5d49" stroke-width="1.8"/>
    <!-- Royal jeweled sash & belt -->
    <path d="M -34 -94 Q 0 -84 34 -94 L 34 -76 Q 0 -66 -34 -76 Z" fill="#325050" stroke="#1e2e2e" stroke-width="1.8"/>
    <rect x="-14" y="-92" width="28" height="19" rx="5" fill="url(#brassGrad)" stroke="#4c3b20" stroke-width="1.6"/>
    <!-- Arms (right arm raised majestically dispatching messengers across bridge!) -->
    <path d="M -36 -142 Q -56 -122 -52 -82 L -36 -78 Q -34 -106 -22 -124 Z" fill="#c96e4c" stroke="#4d2619" stroke-width="2"/>
    <circle cx="-43" cy="-76" r="8" fill="#e2b38c" stroke="#4d3726" stroke-width="1.5"/>
    <path d="M 34 -142 Q 58 -150 76 -166 L 70 -180 Q 48 -168 24 -146 Z" fill="#b45c3c" stroke="#4d2619" stroke-width="2"/>
    <circle cx="76" cy="-174" r="8" fill="#e2b38c" stroke="#4d3726" stroke-width="1.5"/>
    <!-- Neck & Regal Head -->
    <rect x="-10" y="-170" width="20" height="22" rx="4" fill="#d4a077" stroke="#4d3726" stroke-width="1.5"/>
    <ellipse cx="0" cy="-185" rx="20" ry="23" fill="#e6ba94" stroke="#4d3726" stroke-width="2"/>
    <!-- Noble dark beard -->
    <path d="M -18 -182 Q -19 -158 0 -155 Q 19 -158 18 -182 Q 11 -168 0 -170 Q -11 -168 -18 -182 Z" fill="#2d241f"/>
    <circle cx="-6.5" cy="-188" r="2.2" fill="#211915"/>
    <circle cx="6.5" cy="-188" r="2.2" fill="#211915"/>
    <path d="M -11 -195 Q -6 -198 -2 -195 M 2 -195 Q 6 -198 11 -195" stroke="#2d241f" stroke-width="2" fill="none" stroke-linecap="round"/>
    <!-- Tall majestic imperial Sultan turban (Kavuk) with feather plume! -->
    <path d="M 4 -244 Q 18 -266 28 -254 Q 16 -246 8 -234 Z" fill="#e5d7be" stroke="#5b4c39" stroke-width="1.4"/>
    <path d="M -32 -198 Q -42 -238 0 -248 Q 42 -238 32 -198 Q 0 -190 -32 -198 Z" fill="#f7f1e3" stroke="#4f4130" stroke-width="2.2"/>
    <path d="M -33 -212 Q 0 -196 33 -212" fill="none" stroke="#c9b898" stroke-width="2.4"/>
    <path d="M -29 -228 Q 0 -212 29 -228" fill="none" stroke="#c9b898" stroke-width="2"/>
    <!-- Terracotta imperial inner crown peak -->
    <path d="M -12 -246 Q 0 -260 12 -246 Z" fill="#c96e4c" stroke="#4d2619" stroke-width="1.8"/>
    <!-- INTEGRATED OFFICIAL CLAUDE LOGO: Imperial brooch/aigrette on turban + gleaming chest medallion! -->
    ${placeClaude(0, -220, 26, true, '#D97757')}
    ${placeClaude(0, -118, 28, true, '#D97757')}
  </g>`
}

// 3. Noble Bey / Strategist (Codex) — slate-indigo cloak, plumed noble cap, Codex shield-crest
function drawBeyCodex(x, y, s = 1) {
  return `<g id="Char_Bey_Codex" transform="translate(${x},${y}) scale(${s})">
    <ellipse cx="0" cy="4" rx="36" ry="8" fill="#2c241b" opacity="0.22"/>
    <!-- Boots -->
    <path d="M -17 -2 Q -20 -14 -8 -16 L -4 -2 Z" fill="#3b3532" stroke="#211d1a" stroke-width="1.6"/>
    <path d="M 6 -2 Q 8 -14 20 -16 L 21 -2 Z" fill="#3b3532" stroke="#211d1a" stroke-width="1.6"/>
    <!-- Inner cream tunic -->
    <path d="M -15 -138 L 15 -138 L 25 -10 L -25 -10 Z" fill="#efe7d6" stroke="#36322e" stroke-width="2"/>
    <!-- Flowing slate-indigo noble mantle -->
    <path d="M -29 -134 L -10 -140 L -8 -12 L -37 -14 Q -42 -78 -29 -134 Z" fill="#46566e" stroke="#232b36" stroke-width="2"/>
    <path d="M 29 -134 L 10 -140 L 8 -12 L 37 -14 Q 42 -78 29 -134 Z" fill="#38475c" stroke="#232b36" stroke-width="2"/>
    <!-- Silver/brass shoulder clasp & belt -->
    <path d="M -27 -86 Q 0 -78 27 -86 L 27 -71 Q 0 -63 -27 -71 Z" fill="#5e4b36" stroke="#2d2318" stroke-width="1.6"/>
    <rect x="-10" y="-85" width="20" height="15" rx="3" fill="url(#brassGrad)" stroke="#4c3b20" stroke-width="1.4"/>
    <!-- Left arm resting on ceremonial noble shield bearing OFFICIAL CODEX LOGO! -->
    <path d="M -28 -134 Q -46 -118 -42 -80 L -28 -78 Q -28 -104 -18 -120 Z" fill="#4e607a" stroke="#232b36" stroke-width="1.8"/>
    <path d="M 28 -134 Q 46 -116 42 -80 L 28 -78 Q 28 -104 18 -120 Z" fill="#3a4a61" stroke="#232b36" stroke-width="1.8"/>
    <circle cx="-35" cy="-76" r="7" fill="#e2b48d" stroke="#4d3726" stroke-width="1.4"/>
    <circle cx="35" cy="-76" r="7" fill="#e2b48d" stroke="#4d3726" stroke-width="1.4"/>
    <!-- Noble Round Shield / Seal Crest held at right hip -->
    <circle cx="38" cy="-66" r="24" fill="#f8f3e8" stroke="#536073" stroke-width="4.5"/>
    <circle cx="38" cy="-66" r="19" fill="none" stroke="#c3a061" stroke-width="1.6"/>
    ${placeCodex(38, -66, 28, false, '#23201d')}
    <!-- Neck & Head -->
    <rect x="-9" y="-154" width="18" height="20" rx="4" fill="#d4a077" stroke="#4d3726" stroke-width="1.4"/>
    <ellipse cx="0" cy="-168" rx="18" ry="21" fill="#e5b892" stroke="#4d3726" stroke-width="1.8"/>
    <!-- Crisp noble mustache & short beard -->
    <path d="M -11 -160 Q -4 -156 0 -159 Q 4 -156 11 -160 Q 7 -153 0 -154 Q -7 -153 -11 -160 Z" fill="#3d332c"/>
    <path d="M -12 -152 Q 0 -142 12 -152 Q 8 -145 0 -144 Q -8 -145 -12 -152 Z" fill="#3d332c"/>
    <circle cx="-6" cy="-170" r="2.1" fill="#2a221c"/>
    <circle cx="6" cy="-170" r="2.1" fill="#2a221c"/>
    <path d="M -9 -176 Q -5 -178 -2 -176 M 2 -176 Q 5 -178 9 -176" stroke="#3d332c" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    <!-- Noble fur-rimmed Kalpak / Kavuk hat -->
    <path d="M -22 -182 L -19 -216 Q 0 -224 19 -216 L 22 -182 Z" fill="#46566e" stroke="#232b36" stroke-width="2"/>
    <path d="M -25 -178 Q 0 -170 25 -178 L 24 -192 Q 0 -184 -24 -192 Z" fill="#e6dcc8" stroke="#534a3c" stroke-width="1.8"/>
    <!-- INTEGRATED OFFICIAL CODEX LOGO on noble chest medallion & hat crest! -->
    ${placeCodex(0, -110, 22, true, '#23201d')}
    ${placeCodex(0, -203, 17, true, '#23201d')}
  </g>`
}

// ---------------------------------------------------------------------------
// CHARACTERS — RIGHT BANK: Asker & İşçiler (Soldiers & Workers!)
// Origin (0,0) = feet standing on terrace ground
// ---------------------------------------------------------------------------

// 4. Soldier / Guard (Asker) — helmet, spear, steel-slate tunic, big shield with DeepSeek whale!
function drawSoldierDSH(x, y, s = 1) {
  return `<g id="Char_Soldier_DSH" transform="translate(${x},${y}) scale(${s})">
    <ellipse cx="0" cy="4" rx="34" ry="8" fill="#2c241b" opacity="0.22"/>
    <!-- Tall spear held firmly in right hand -->
    <line x1="-38" y1="-238" x2="-38" y2="2" stroke="#5b432e" stroke-width="5.5" stroke-linecap="round"/>
    <polygon points="-38,-258 -46,-234 -38,-228 -30,-234" fill="#b8c6c9" stroke="#303d42" stroke-width="1.8"/>
    <!-- Boots & greaves -->
    <path d="M -18 -2 L -20 -26 L -6 -26 L -4 -2 Z" fill="#3a332b" stroke="#221d18" stroke-width="1.6"/>
    <path d="M 6 -2 L 8 -26 L 22 -26 L 20 -2 Z" fill="#3a332b" stroke="#221d18" stroke-width="1.6"/>
    <!-- DeepSeek marine-teal soldier surcoat/tabard -->
    <path d="M -24 -138 L 24 -138 L 30 -24 L -30 -24 Z" fill="#2a556a" stroke="#1b303d" stroke-width="2"/>
    <!-- Steel breastplate -->
    <path d="M -24 -136 L 24 -136 L 20 -86 Q 0 -78 -20 -86 Z" fill="#8b9ca3" stroke="#2f3f45" stroke-width="2"/>
    <path d="M -22 -132 L -4 -132 L -6 -92 L -18 -96 Z" fill="#a8b8bd" opacity="0.5"/>
    <!-- Leather belt -->
    <rect x="-26" y="-82" width="52" height="11" rx="3" fill="#59422e" stroke="#2b1f14" stroke-width="1.5"/>
    <rect x="-7" y="-83" width="14" height="13" rx="2" fill="url(#brassGrad)" stroke="#4a381d" stroke-width="1.2"/>
    <!-- Armored shoulders & arms -->
    <ellipse cx="-26" cy="-126" rx="12" ry="11" fill="#7c8e96" stroke="#2d3b42" stroke-width="1.8"/>
    <ellipse cx="26" cy="-126" rx="12" ry="11" fill="#7c8e96" stroke="#2d3b42" stroke-width="1.8"/>
    <path d="M -32 -122 L -42 -96 L -34 -90 L -22 -114 Z" fill="#325c70" stroke="#1d323d" stroke-width="1.8"/>
    <circle cx="-38" cy="-94" r="7" fill="#d9aa82" stroke="#4d3726" stroke-width="1.4"/>
    <!-- Round wooden-rimmed shield bearing REAL OFFICIAL DEEPSEEK WHALE! -->
    <circle cx="32" cy="-84" r="32" fill="#e6f0ee" stroke="#5f4a32" stroke-width="6"/>
    <circle cx="32" cy="-84" r="27" fill="none" stroke="#2c5970" stroke-width="2"/>
    ${placeDeepSeek(32, -84, 38, '#1d445d')}
    <!-- Neck & Head -->
    <rect x="-8" y="-154" width="16" height="20" rx="4" fill="#cfa078" stroke="#4d3726" stroke-width="1.4"/>
    <ellipse cx="0" cy="-168" rx="17" ry="19" fill="#e0b28c" stroke="#4d3726" stroke-width="1.8"/>
    <circle cx="-5.5" cy="-170" r="2" fill="#2a221c"/>
    <circle cx="5.5" cy="-170" r="2" fill="#2a221c"/>
    <path d="M -8 -159 Q 0 -155 8 -159" stroke="#3c3027" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <!-- Pointed steel-slate helmet (Miğfer) with brass rim -->
    <path d="M -21 -178 Q -20 -208 0 -218 Q 20 -208 21 -178 Z" fill="#82949c" stroke="#2f3f45" stroke-width="2"/>
    <path d="M -23 -176 Q 0 -170 23 -176 L 23 -183 Q 0 -177 -23 -183 Z" fill="url(#brassGrad)" stroke="#47361d" stroke-width="1.5"/>
    <line x1="0" y1="-218" x2="0" y2="-228" stroke="#b8c6c9" stroke-width="3" stroke-linecap="round"/>
  </g>`
}

// 5. Master Craftsman / Builder (Usta) — leather apron, rolled blueprint, wooden mallet, DeepSeek crest
function drawCraftsmanDSH(x, y, s = 1) {
  return `<g id="Char_Craftsman_DSH" transform="translate(${x},${y}) scale(${s})">
    <ellipse cx="0" cy="4" rx="35" ry="8" fill="#2c241b" opacity="0.22"/>
    <!-- Sturdy boots & trousers -->
    <path d="M -19 -2 L -21 -34 L -5 -34 L -3 -2 Z" fill="#463a2e" stroke="#261f18" stroke-width="1.6"/>
    <path d="M 5 -2 L 7 -34 L 21 -34 L 19 -2 Z" fill="#463a2e" stroke="#261f18" stroke-width="1.6"/>
    <!-- Deep teal work tunic -->
    <path d="M -26 -140 L 26 -140 L 28 -32 L -28 -32 Z" fill="#2d5b6e" stroke="#1b3440" stroke-width="2"/>
    <!-- Warm leather craftsman apron featuring OFFICIAL DEEPSEEK WHALE emblem! -->
    <path d="M -17 -126 L 17 -126 L 22 -28 L -22 -28 Z" fill="#9e6d43" stroke="#472f1b" stroke-width="2"/>
    <path d="M -12 -126 L -14 -140 M 12 -126 L 14 -140" stroke="#472f1b" stroke-width="3"/>
    <!-- Apron light parchment patch holding whale emblem -->
    <rect x="-15" y="-102" width="30" height="30" rx="6" fill="#eef4f2" stroke="#472f1b" stroke-width="1.6"/>
    ${placeDeepSeek(0, -87, 23, '#1d445d')}
    <!-- Tool belt -->
    <rect x="-26" y="-66" width="52" height="10" rx="3" fill="#593c23" stroke="#2a1b0e" stroke-width="1.5"/>
    <!-- Arms: left holding wooden mallet, right holding blueprint scroll -->
    <path d="M -26 -136 Q -44 -120 -42 -84 L -28 -82 Q -26 -104 -18 -118 Z" fill="#35687c" stroke="#1b3440" stroke-width="1.8"/>
    <g transform="translate(-40,-84) rotate(-28)">
      <rect x="-3" y="-34" width="6" height="44" rx="2" fill="#82603d" stroke="#3b2917" stroke-width="1.4"/>
      <rect x="-13" y="-44" width="26" height="15" rx="3" fill="#a89e8c" stroke="#403a32" stroke-width="1.8"/>
    </g>
    <circle cx="-36" cy="-80" r="7" fill="#dfaf86" stroke="#4d3726" stroke-width="1.4"/>
    <path d="M 26 -136 Q 44 -118 42 -84 L 28 -82 Q 26 -104 18 -118 Z" fill="#2a5566" stroke="#1b3440" stroke-width="1.8"/>
    <g transform="translate(40,-88) rotate(22)">
      <rect x="-6" y="-22" width="12" height="42" rx="3" fill="#e9f2f0" stroke="#3e595e" stroke-width="1.6"/>
      <rect x="-7" y="-2" width="14" height="5" fill="#c06c4d"/>
    </g>
    <circle cx="36" cy="-82" r="7" fill="#dfaf86" stroke="#4d3726" stroke-width="1.4"/>
    <!-- Neck & Head -->
    <rect x="-8" y="-154" width="16" height="20" rx="4" fill="#d19d74" stroke="#4d3726" stroke-width="1.4"/>
    <ellipse cx="0" cy="-168" rx="18" ry="20" fill="#e2b38c" stroke="#4d3726" stroke-width="1.8"/>
    <path d="M -14 -161 Q -14 -146 0 -145 Q 14 -146 14 -161 Q 8 -154 0 -154 Q -8 -154 -14 -161 Z" fill="#4f3a2c"/>
    <circle cx="-6" cy="-170" r="2" fill="#2a221c"/>
    <circle cx="6" cy="-170" r="2" fill="#2a221c"/>
    <!-- Warm cloth craftsman cap with DeepSeek brass pin -->
    <path d="M -21 -180 Q -20 -206 0 -208 Q 22 -206 21 -180 Z" fill="#2a556a" stroke="#18303b" stroke-width="2"/>
    <path d="M -22 -178 Q 0 -172 22 -178 L 21 -185 Q 0 -179 -21 -185 Z" fill="#c79e60" stroke="#4a381d" stroke-width="1.4"/>
    <circle cx="0" cy="-194" r="9.5" fill="#eef4f2" stroke="#1d445d" stroke-width="1.3"/>
    ${placeDeepSeek(0, -194, 14, '#1d445d')}
  </g>`
}

// 6. Worker / Artisan (İşçi) — active stance carrying wooden crate of scrolls, DeepSeek vest emblem
function drawWorkerDSH(x, y, s = 1) {
  return `<g id="Char_Worker_DSH" transform="translate(${x},${y}) scale(${s})">
    <ellipse cx="0" cy="4" rx="32" ry="7.5" fill="#2c241b" opacity="0.22"/>
    <!-- Boots & rolled work trousers -->
    <path d="M -17 -2 L -19 -32 L -5 -32 L -3 -2 Z" fill="#4f4234" stroke="#282018" stroke-width="1.6"/>
    <path d="M 5 -2 L 7 -32 L 19 -32 L 17 -2 Z" fill="#4f4234" stroke="#282018" stroke-width="1.6"/>
    <!-- Cream shirt + DeepSeek marine-teal worker vest -->
    <path d="M -22 -136 L 22 -136 L 24 -32 L -24 -32 Z" fill="#ede4d1" stroke="#3c342b" stroke-width="1.8"/>
    <path d="M -22 -136 L -5 -136 L -5 -68 L -22 -68 Z" fill="#3b6b78" stroke="#1d3942" stroke-width="1.8"/>
    <path d="M 5 -136 L 22 -136 L 22 -68 L 5 -68 Z" fill="#3b6b78" stroke="#1d3942" stroke-width="1.8"/>
    <!-- Rope sash -->
    <rect x="-24" y="-70" width="48" height="9" rx="3" fill="#a88659" stroke="#47351e" stroke-width="1.4"/>
    <!-- Arms carrying wooden task crate with rolled scrolls! -->
    <path d="M -22 -132 Q -38 -114 -32 -88 L -18 -86 Q -20 -106 -12 -118 Z" fill="#ede4d1" stroke="#3c342b" stroke-width="1.6"/>
    <path d="M 22 -132 Q 38 -114 32 -88 L 18 -86 Q 20 -106 12 -118 Z" fill="#ede4d1" stroke="#3c342b" stroke-width="1.6"/>
    <!-- Wooden task crate -->
    <rect x="-26" y="-114" width="52" height="32" rx="4" fill="#b38858" stroke="#4a341c" stroke-width="2"/>
    <line x1="-26" y1="-98" x2="26" y2="-98" stroke="#6d4f2e" stroke-width="1.6"/>
    <!-- Rolled scrolls peeking out of the crate -->
    <circle cx="-12" cy="-118" r="6" fill="#f5eddc" stroke="#5b4a36" stroke-width="1.5"/>
    <circle cx="0" cy="-120" r="6" fill="#f5eddc" stroke="#5b4a36" stroke-width="1.5"/>
    <circle cx="12" cy="-117" r="6" fill="#f5eddc" stroke="#5b4a36" stroke-width="1.5"/>
    <!-- INTEGRATED OFFICIAL DEEPSEEK WHALE stamped on the wooden crate! -->
    <rect x="-12" y="-109" width="24" height="22" rx="4" fill="#eef4f2" opacity="0.92"/>
    ${placeDeepSeek(0, -98, 18, '#1d445d')}
    <circle cx="-26" cy="-94" r="6.5" fill="#e2b38c" stroke="#4d3726" stroke-width="1.4"/>
    <circle cx="26" cy="-94" r="6.5" fill="#e2b38c" stroke="#4d3726" stroke-width="1.4"/>
    <!-- Neck & Head -->
    <rect x="-8" y="-152" width="16" height="18" rx="4" fill="#d19d74" stroke="#4d3726" stroke-width="1.4"/>
    <ellipse cx="0" cy="-166" rx="17" ry="19" fill="#e5b892" stroke="#4d3726" stroke-width="1.8"/>
    <circle cx="-5.5" cy="-168" r="2" fill="#2a221c"/>
    <circle cx="5.5" cy="-168" r="2" fill="#2a221c"/>
    <path d="M -5 -158 Q 0 -154 5 -158" stroke="#4d3726" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    <!-- Tied worker bandana/headwrap -->
    <path d="M -18 -176 Q 0 -198 18 -176 Q 0 -170 -18 -176 Z" fill="#4f7c78" stroke="#233d3b" stroke-width="1.8"/>
    <path d="M 16 -177 L 28 -168 L 22 -162 L 13 -172 Z" fill="#3f6965" stroke="#233d3b" stroke-width="1.4"/>
  </g>`
}

// ---------------------------------------------------------------------------
// ANIMAL MESSENGERS ACROSS THE STONE BRIDGE!
// 1. Horse Courier (Atlı Ulak) — left slope heading right
// 2. Messenger Bird (Haberci Kuş) — soaring above center arch carrying scroll
// 3. Messenger Wolf (Haberci Kurt) — bounding downhill on right slope
// ---------------------------------------------------------------------------

function drawHorseCourier(x, y, s = 1, angleDeg = -20) {
  return `<g id="Messenger_Horse_Courier" transform="translate(${x},${y}) rotate(${angleDeg}) scale(${s})">
    <!-- Dust puffs trailing behind hooves on stone deck -->
    <g fill="#f0e6d2" opacity="0.62">
      <circle cx="-90" cy="-6" r="10"/>
      <circle cx="-110" cy="-2" r="7.5"/>
      <circle cx="-78" cy="-14" r="6"/>
    </g>
    <!-- Soft shadow on stone deck -->
    <ellipse cx="0" cy="3" rx="64" ry="7.5" fill="#2e261d" opacity="0.22"/>
    <!-- Flowing dark tail -->
    <path d="M -46 -48 Q -78 -56 -96 -28 Q -74 -36 -50 -36 Z" fill="#3b2618" stroke="#231710" stroke-width="1.6"/>
    <!-- Back legs (galloping stride) -->
    <path d="M -34 -34 L -56 -12 L -70 -2 L -62 0 L -46 -10 L -24 -30 Z" fill="#6b4428" stroke="#2a1b10" stroke-width="1.8"/>
    <path d="M -22 -32 L -34 -6 L -28 2 L -20 0 L -22 -10 L -12 -30 Z" fill="#825534" stroke="#2a1b10" stroke-width="1.8"/>
    <!-- Front legs (dynamic reach) -->
    <path d="M 28 -34 L 50 -14 L 66 -6 L 60 0 L 42 -8 L 20 -28 Z" fill="#6b4428" stroke="#2a1b10" stroke-width="1.8"/>
    <path d="M 32 -36 L 58 -22 L 76 -14 L 72 -6 L 50 -14 L 24 -30 Z" fill="#8c5c39" stroke="#2a1b10" stroke-width="1.8"/>
    <!-- Sculpted horse body & haunches -->
    <path d="M -48 -42 Q -52 -66 -22 -64 L 24 -62 Q 46 -62 46 -42 Q 44 -26 20 -26 L -22 -26 Q -44 -26 -48 -42 Z" fill="#8d5d3a" stroke="#2d1d12" stroke-width="2.2"/>
    <path d="M -36 -60 Q -48 -52 -42 -36 Q -32 -44 -22 -58 Z" fill="#a2704a" opacity="0.45"/>
    <!-- Arched noble stallion neck -->
    <path d="M 24 -56 Q 38 -84 52 -100 L 66 -90 Q 58 -68 44 -42 Z" fill="#8d5d3a" stroke="#2d1d12" stroke-width="2.2"/>
    <!-- Flowing dark mane along neck crest -->
    <path d="M 52 -100 Q 34 -88 26 -62 L 38 -64 Q 44 -80 56 -90 Z" fill="#3b2618"/>
    <!-- Graceful sculpted horse head, muzzle & ears -->
    <path d="M 50 -98 Q 62 -104 78 -90 Q 88 -82 82 -74 Q 72 -74 58 -82 Q 48 -88 50 -98 Z" fill="#825534" stroke="#2d1d12" stroke-width="2"/>
    <polygon points="50,-98 52,-114 60,-99" fill="#6b4428" stroke="#2d1d12" stroke-width="1.6"/>
    <circle cx="64" cy="-91" r="2.2" fill="#1e1510"/>
    <!-- Terracotta royal saddle blanket & brass trim -->
    <path d="M -26 -64 L 16 -64 L 14 -42 L -24 -42 Z" fill="#c26a4a" stroke="#4d2619" stroke-width="1.8"/>
    <line x1="-24" y1="-47" x2="14" y2="-47" stroke="#e4c282" stroke-width="2.4"/>
    <!-- Sealed message scroll strapped neatly to saddlebag -->
    <rect x="-32" y="-56" width="16" height="9" rx="2.5" fill="#f6efe0" stroke="#5b4b38" stroke-width="1.4" transform="rotate(-12,-24,-51)"/>
    <!-- Reins -->
    <path d="M 76 -78 Q 48 -70 20 -78" fill="none" stroke="#3c2a1b" stroke-width="1.8"/>
    <!-- Cloaked Courier Rider seated snugly in the saddle -->
    <path d="M -18 -64 Q -52 -78 -62 -60 Q -36 -60 -10 -56 Z" fill="#355858" stroke="#1e2f2f" stroke-width="1.8"/>
    <path d="M -12 -58 L 8 -58 L 12 -88 L -8 -90 Z" fill="#3f6969" stroke="#1e2f2f" stroke-width="1.8"/>
    <path d="M 2 -82 L 22 -76" stroke="#3f6969" stroke-width="6.5" stroke-linecap="round"/>
    <circle cx="22" cy="-76" r="4.5" fill="#e2b38c" stroke="#4d3726" stroke-width="1"/>
    <!-- Rider head & terracotta cap -->
    <circle cx="2" cy="-102" r="10.5" fill="#e2b38c" stroke="#4d3726" stroke-width="1.6"/>
    <path d="M -9 -104 Q -4 -120 14 -112 Q 10 -102 -9 -104 Z" fill="#c96e4c" stroke="#4d2619" stroke-width="1.6"/>
    <!-- Small raised dispatch scroll held back -->
    <path d="M -6 -84 L -24 -94" stroke="#355858" stroke-width="6" stroke-linecap="round"/>
    <g transform="translate(-28,-98) rotate(-32)">
      <rect x="-10" y="-3.5" width="20" height="7" rx="2" fill="#f6efe0" stroke="#5b4b38" stroke-width="1.4"/>
      <rect x="-2" y="-4" width="4" height="8" fill="#c06c4d"/>
    </g>
  </g>`
}

function drawMessengerBird(x, y, s = 1, angleDeg = -4) {
  return `<g id="Messenger_Bird" transform="translate(${x},${y}) rotate(${angleDeg}) scale(${s})">
    <!-- Subtle sunlit halo behind bird so it pops against sky -->
    <circle cx="0" cy="-10" r="48" fill="#fffaf0" opacity="0.28"/>
    <!-- Far sweeping wing -->
    <path d="M -4 -6 Q -26 -58 -68 -66 Q -54 -36 -38 -20 Q -18 -8 -4 -6 Z" fill="#d9e2e2" stroke="#344a50" stroke-width="2"/>
    <!-- Tail fan -->
    <path d="M -24 6 Q -56 18 -64 4 Q -52 -6 -26 -4 Z" fill="#c7d6d8" stroke="#344a50" stroke-width="1.8"/>
    <!-- Graceful sleek body -->
    <path d="M -28 -2 Q -4 -18 28 -10 Q 42 -6 46 2 Q 28 14 -12 10 Q -26 8 -28 -2 Z" fill="#f8f4ec" stroke="#344a50" stroke-width="2.2"/>
    <!-- Beak & eye -->
    <polygon points="44,-3 58,0 44,4" fill="#c88d42" stroke="#5b3d17" stroke-width="1.4"/>
    <circle cx="36" cy="-4" r="2.6" fill="#223036"/>
    <!-- Near dramatic raised wing with feather lines -->
    <path d="M -2 -8 Q 10 -66 -32 -88 Q -38 -52 -24 -26 Q -12 -10 -2 -8 Z" fill="#faf6ee" stroke="#344a50" stroke-width="2.2"/>
    <path d="M -12 -32 L -28 -72 M -6 -24 L -18 -66 M -18 -24 L -32 -52" stroke="#9eb3b8" stroke-width="1.6" stroke-linecap="round"/>
    <!-- Tiny claws carrying tied parchment message scroll with wax seal! -->
    <path d="M 10 10 L 8 22 M 18 9 L 20 22" stroke="#b57d3b" stroke-width="2.4" stroke-linecap="round"/>
    <g transform="translate(16,26) rotate(8)">
      <rect x="-18" y="-6.5" width="36" height="13" rx="4" fill="#f5ebda" stroke="#594937" stroke-width="1.8"/>
      <ellipse cx="-18" cy="0" rx="3" ry="6.5" fill="#d9cbb0" stroke="#594937" stroke-width="1.4"/>
      <rect x="-3" y="-7.5" width="6" height="15" fill="#c06c4d"/>
      <circle cx="0" cy="0" r="4" fill="#b44f38" stroke="#6d2a1b" stroke-width="1"/>
    </g>
  </g>`
}

function drawMessengerWolf(x, y, s = 1, angleDeg = 22) {
  return `<g id="Messenger_Wolf" transform="translate(${x},${y}) rotate(${angleDeg}) scale(${s})">
    <ellipse cx="0" cy="4" rx="58" ry="7.5" fill="#2e261d" opacity="0.22"/>
    <!-- Flowing bushy wolf tail -->
    <path d="M -42 -36 Q -78 -48 -92 -28 Q -74 -16 -46 -22 Z" fill="#5e6d75" stroke="#263136" stroke-width="2"/>
    <path d="M -88 -29 Q -76 -38 -68 -30 Q -76 -22 -88 -29 Z" fill="#dce3e3"/>
    <!-- Hind bounding legs -->
    <path d="M -32 -26 L -54 -6 L -68 2 L -58 4 L -40 -6 L -20 -24 Z" fill="#4f5d64" stroke="#263136" stroke-width="1.8"/>
    <path d="M -22 -24 L -38 -2 L -32 4 L -24 2 L -24 -8 L -10 -22 Z" fill="#6d7c84" stroke="#263136" stroke-width="1.8"/>
    <!-- Front leaping legs -->
    <path d="M 28 -26 L 52 -12 L 66 -2 L 58 2 L 42 -6 L 20 -22 Z" fill="#4f5d64" stroke="#263136" stroke-width="1.8"/>
    <path d="M 32 -28 L 62 -20 L 76 -12 L 72 -4 L 52 -12 L 24 -24 Z" fill="#778790" stroke="#263136" stroke-width="1.8"/>
    <!-- Lithe muscular wolf body -->
    <path d="M -42 -32 Q -40 -48 -14 -46 L 26 -48 Q 48 -48 48 -32 Q 44 -18 22 -18 L -16 -20 Q -36 -20 -42 -32 Z" fill="#6d7c84" stroke="#263136" stroke-width="2.2"/>
    <!-- Lighter cream chest ruff & underbelly -->
    <path d="M 16 -22 Q 40 -20 48 -34 Q 52 -42 42 -48 Q 30 -32 16 -22 Z" fill="#d7dfdf"/>
    <!-- Sleek head, snout & perked pointed ears -->
    <path d="M 42 -46 L 62 -56 L 86 -46 L 78 -36 L 54 -32 Z" fill="#63727a" stroke="#263136" stroke-width="2"/>
    <path d="M 56 -36 L 78 -38 L 72 -32 L 52 -30 Z" fill="#dce3e3"/>
    <polygon points="48,-50 44,-68 58,-54" fill="#5e6d75" stroke="#263136" stroke-width="1.8"/>
    <polygon points="58,-54 62,-68 68,-52" fill="#4d5a61" stroke="#263136" stroke-width="1.6"/>
    <circle cx="84" cy="-45" r="2.6" fill="#1e2426"/>
    <circle cx="64" cy="-46" r="2.2" fill="#f0c869" stroke="#222" stroke-width="0.7"/>
    <!-- Leather messenger harness & strapped scroll tube on wolf's back! -->
    <path d="M -8 -48 L 4 -20 M 14 -48 L 24 -22" stroke="#5c3e26" stroke-width="5" stroke-linecap="round"/>
    <g transform="translate(2,-54) rotate(-8)">
      <rect x="-18" y="-6.5" width="36" height="13" rx="4" fill="#f5ebda" stroke="#594937" stroke-width="1.8"/>
      <rect x="-12" y="-7" width="4.5" height="14" fill="#c06c4d"/>
      <rect x="7" y="-7" width="4.5" height="14" fill="#c06c4d"/>
      <circle cx="0" cy="0" r="3.6" fill="#bd9659" stroke="#4a381d" stroke-width="1"/>
    </g>
  </g>`
}

// ---------------------------------------------------------------------------
// Build Complete SVG Document
// ---------------------------------------------------------------------------
const parts = []
const add = (s) => parts.push(s)

add(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`)
add(`<title>DSH-BRIDGE — Sultans &amp; Nobles send messages by Horse, Bird and Wolf to Soldiers &amp; Workers</title>`)

add(`<defs>
  <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#cfe2e8"/>
    <stop offset="35%" stop-color="#deedf0"/>
    <stop offset="72%" stop-color="#eff4ef"/>
    <stop offset="100%" stop-color="#dce7e2"/>
  </linearGradient>
  <radialGradient id="skyHaze" cx="0.5" cy="0.33" r="0.46">
    <stop offset="0%" stop-color="#fffdf6" stop-opacity="0.65"/>
    <stop offset="100%" stop-color="#e3eceb" stop-opacity="0"/>
  </radialGradient>

  <linearGradient id="mtnFarCenterL" x1="0" y1="0" x2="0.4" y2="1">
    <stop offset="0%" stop-color="#dce5e6"/>
    <stop offset="100%" stop-color="#a8c0c4"/>
  </linearGradient>
  <linearGradient id="mtnFarCenterR" x1="0" y1="0" x2="0.6" y2="1">
    <stop offset="0%" stop-color="#aec3c9"/>
    <stop offset="100%" stop-color="#85a4ad"/>
  </linearGradient>
  <linearGradient id="mtnFarRight" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#c9dbdc"/>
    <stop offset="100%" stop-color="#96b7b8"/>
  </linearGradient>
  <linearGradient id="mtnMidLeft" x1="0" y1="0" x2="0.3" y2="1">
    <stop offset="0%" stop-color="#769aa6"/>
    <stop offset="100%" stop-color="#517684"/>
  </linearGradient>
  <linearGradient id="mtnMidRight" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#82aba9"/>
    <stop offset="100%" stop-color="#588288"/>
  </linearGradient>

  <linearGradient id="riverGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#cbe6e5"/>
    <stop offset="18%" stop-color="#9ed0d5"/>
    <stop offset="50%" stop-color="#6aa6b6"/>
    <stop offset="82%" stop-color="#4e899f"/>
    <stop offset="100%" stop-color="#396d83"/>
  </linearGradient>
  <radialGradient id="riverMistGlow" cx="0.5" cy="0.1" r="0.45">
    <stop offset="0%" stop-color="#f5f8f2" stop-opacity="0.72"/>
    <stop offset="60%" stop-color="#badfdf" stop-opacity="0.28"/>
    <stop offset="100%" stop-color="#70adc2" stop-opacity="0"/>
  </radialGradient>

  <linearGradient id="stoneWallGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#cbbda9"/>
    <stop offset="48%" stop-color="#b0a38e"/>
    <stop offset="100%" stop-color="#847969"/>
  </linearGradient>
  <linearGradient id="stonePierGrad" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="#a29582"/>
    <stop offset="45%" stop-color="#cabda9"/>
    <stop offset="100%" stop-color="#8a7e6d"/>
  </linearGradient>
  <linearGradient id="soffitGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#1e2d34"/>
    <stop offset="55%" stop-color="#34464e"/>
    <stop offset="100%" stop-color="#55615e"/>
  </linearGradient>
  <linearGradient id="parapetGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#d8ceb9"/>
    <stop offset="100%" stop-color="#9e9381"/>
  </linearGradient>

  <linearGradient id="woodFrameGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#8c6f4f"/>
    <stop offset="45%" stop-color="#6f553b"/>
    <stop offset="100%" stop-color="#4e3b29"/>
  </linearGradient>
  <linearGradient id="parchmentGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#f7f1e3"/>
    <stop offset="60%" stop-color="#eee5d2"/>
    <stop offset="100%" stop-color="#dfd3b9"/>
  </linearGradient>
  <linearGradient id="headerPlaqueGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#476664"/>
    <stop offset="100%" stop-color="#2f494a"/>
  </linearGradient>
  <linearGradient id="brassGrad" x1="0" y1="0" x2="0.4" y2="1">
    <stop offset="0%" stop-color="#e8d09f"/>
    <stop offset="55%" stop-color="#bd9659"/>
    <stop offset="100%" stop-color="#7d6035"/>
  </linearGradient>
  <linearGradient id="ribbonParchment" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="#ddd1b8"/>
    <stop offset="50%" stop-color="#f6efe0"/>
    <stop offset="100%" stop-color="#ddd1b8"/>
  </linearGradient>
  <linearGradient id="standardBannerGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#2e596e"/>
    <stop offset="100%" stop-color="#1e3d4f"/>
  </linearGradient>

  <linearGradient id="bankGrassL" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#849862"/>
    <stop offset="100%" stop-color="#486145"/>
  </linearGradient>
  <linearGradient id="bankGrassR" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#7b8f5c"/>
    <stop offset="100%" stop-color="#3e5640"/>
  </linearGradient>

  <filter id="glowSoft" x="-40%" y="-40%" width="180%" height="180%">
    <feGaussianBlur stdDeviation="9"/>
  </filter>
  <filter id="cloudBlur" x="-30%" y="-60%" width="160%" height="220%">
    <feGaussianBlur stdDeviation="12"/>
  </filter>
  <filter id="softShadow" x="-20%" y="-20%" width="140%" height="140%">
    <feGaussianBlur stdDeviation="5"/>
  </filter>

  <!-- Bridge masonry clip -->
  <clipPath id="bridgeMasonryClip">
    <path d="M 0 518
             L 485 518
             C 555 518, 620 494, 690 460
             C 800 406, 905 384, 1000 384
             C 1095 384, 1200 406, 1310 460
             C 1380 494, 1445 518, 1515 518
             L 2000 518
             L 2000 985
             L 1465 985
             C 1435 685, 1235 504, 1000 504
             C 765 504, 565 685, 535 985
             L 420 985
             L 415 925
             C 412 835, 368 796, 312 796
             C 256 796, 212 835, 208 925
             L 195 960
             L 0 960 Z"/>
  </clipPath>

  <!-- Curved Text Paths -->
  <path id="titleCurvePath" d="M 720 266 Q 1000 176 1280 266"/>
  <path id="topRibbonTextPath" d="M 716 322 Q 1000 226 1284 322"/>
  <path id="botRibbonTextPath" d="M 52 722 Q 287 796 522 722"/>
</defs>`)

// 1. SKY + SOFT CLOUDS
add(`<g id="01_Sky">
  <rect x="0" y="0" width="${W}" height="${H}" fill="url(#skyGrad)"/>
  <ellipse cx="1000" cy="340" rx="780" ry="310" fill="url(#skyHaze)"/>
  <g filter="url(#cloudBlur)" fill="#fffdf6" opacity="0.65">
    <ellipse cx="320" cy="128" rx="165" ry="26"/>
    <ellipse cx="430" cy="112" rx="105" ry="22"/>
    <ellipse cx="1310" cy="118" rx="150" ry="22"/>
    <ellipse cx="1680" cy="88" rx="140" ry="20"/>
    <ellipse cx="780" cy="168" rx="115" ry="18"/>
  </g>
</g>`)

// 2. FAR MOUNTAINS
add(`<g id="02_Mountains_Far">
  <path d="M 0 360 L 420 390 L 660 288 L 760 296 L 880 350 L 920 520 L 0 520 Z" fill="#c9dce0"/>
  <path d="M 790 420 L 892 212 L 945 186 L 1015 178 L 1085 198 L 1185 232 L 1365 292 L 1460 350 L 1460 540 L 760 540 Z" fill="url(#mtnFarCenterL)"/>
  <path d="M 1015 178 L 1085 198 L 1185 232 L 1365 292 L 1460 350 L 1460 540 L 1030 540 L 985 280 Z" fill="url(#mtnFarCenterR)"/>
  <path d="M 945 186 L 1015 178 L 988 265 L 920 310 L 870 280 Z" fill="#e4eceb" opacity="0.72"/>
  <path d="M 945 186 L 972 250 L 908 320 L 892 212 Z" fill="#9fbcc8" opacity="0.48"/>
  <path d="M 1015 178 L 1085 198 L 1130 278 L 1060 320 L 1020 260 Z" fill="#b7cdd4" opacity="0.54"/>
  <path d="M 1185 232 L 1265 268 L 1310 340 L 1170 330 Z" fill="#7c9faf" opacity="0.42"/>
  <path d="M 1360 330 L 1540 206 L 1715 142 L 1785 172 L 1885 238 L 2000 285 L 2000 540 L 1340 540 Z" fill="url(#mtnFarRight)"/>
  <path d="M 1715 142 L 1785 172 L 1885 238 L 2000 285 L 2000 540 L 1660 540 L 1690 250 Z" fill="#92b4ba" opacity="0.52"/>
  <path d="M 1540 206 L 1715 142 L 1650 255 L 1475 290 Z" fill="#d9e6e4" opacity="0.65"/>
</g>`)

// 3. MID MOUNTAINS
add(`<g id="03_Mountains_Mid">
  <path d="M 0 110 L 85 128 L 185 205 L 330 250 L 420 340 L 560 400 L 700 465 L 700 590 L 0 590 Z" fill="url(#mtnMidLeft)"/>
  <path d="M 0 110 L 85 128 L 145 255 L 40 310 L 0 280 Z" fill="#5b8191" opacity="0.68"/>
  <path d="M 85 128 L 185 205 L 250 320 L 155 300 Z" fill="#88acb6" opacity="0.45"/>
  <path d="M 185 205 L 330 250 L 385 370 L 265 340 Z" fill="#4f7181" opacity="0.48"/>
  <path d="M 330 250 L 420 340 L 490 420 L 370 390 Z" fill="#80a4b0" opacity="0.45"/>
  <path d="M 275 310 L 410 302 L 545 362 L 660 420 L 660 540 L 275 540 Z" fill="#9ebbc1" opacity="0.62"/>
  <path d="M 1220 365 L 1365 278 L 1455 292 L 1590 365 L 1765 310 L 1940 278 L 2000 295 L 2000 580 L 1220 580 Z" fill="url(#mtnMidRight)"/>
  <path d="M 1365 278 L 1455 292 L 1485 400 L 1320 420 Z" fill="#679196" opacity="0.5"/>
  <path d="M 1765 310 L 1940 278 L 2000 295 L 2000 440 L 1720 420 Z" fill="#588289" opacity="0.52"/>
</g>`)

// 4. VALLEY DISTANT HILLS & PINES
add(`<g id="04_Valley_Distant_Trees">
  <path d="M 520 795 Q 760 725 1000 790 Q 1240 725 1480 795 L 1480 865 L 520 865 Z" fill="#bfd3c5" opacity="0.82"/>
  <path d="M 520 810 Q 675 695 835 712 Q 935 722 990 832 L 520 855 Z" fill="#9eb495"/>
  <path d="M 1010 832 Q 1120 690 1255 685 Q 1370 680 1480 765 L 1480 855 Z" fill="#8faa92"/>
  <path d="M 535 832 Q 735 738 972 828 L 972 872 L 535 872 Z" fill="#809c80"/>
  <path d="M 1028 828 Q 1210 715 1465 785 L 1465 872 L 1028 872 Z" fill="#6e8d76"/>
  ${[
    [1102, 796, 68, 34, '#668275'],
    [1128, 794, 82, 38, '#58776b'],
    [1156, 796, 74, 34, '#658576'],
    [1184, 794, 86, 40, '#4f6e62'],
    [1212, 794, 72, 34, '#5c7b6e'],
    [830, 804, 62, 30, '#6e8a79'],
    [855, 806, 70, 32, '#5d7a6c'],
    [882, 804, 56, 28, '#718d7b'],
  ]
    .map(([px, py, ph, pw, col]) => pineTree(px, py, ph, pw, col))
    .join('')}
  <path d="M 540 852 Q 740 812 965 835 Q 890 865 540 875 Z" fill="#b4bf7f"/>
  <path d="M 1035 835 Q 1265 802 1465 838 Q 1340 868 1035 865 Z" fill="#9daf75"/>
</g>`)

// 5. BACKGROUND TREES (placed neatly framing left & right terraces)
add(`<g id="05_Trees_Background">
  ${roundTree(20, 505, 76, 42, '#748f60', '#4f6a4b', '#9cb070')}
  ${pineTree(96, 520, 210, 112, '#385b5c', '#5f8b86')}
  ${pineTree(468, 522, 165, 92, '#44675f', '#6e9487')}
  ${roundTree(420, 515, 58, 30, '#879d64', '#5c724d', '#b5be7c')}
  ${roundTree(1528, 520, 52, 26, '#8b9e66', '#5e7350', '#b8c17c')}
  ${pineTree(1910, 530, 265, 130, '#365a5b', '#5c8a85')}
  ${roundTree(1966, 518, 72, 74, '#c27d52', '#925243', '#e2a266')}
</g>`)

// 6. RIVER & REFLECTIONS
add(`<g id="06_River">
  <rect x="0" y="832" width="2000" height="362" fill="url(#riverGrad)"/>
  <path d="M 962 830 Q 1005 832 1038 830 Q 1072 868 1032 908 Q 985 950 1075 1015 Q 1145 1085 1130 1194 L 835 1194 Q 875 1095 940 1020 Q 988 965 925 910 Q 890 870 962 830 Z" fill="#caeae8" opacity="0.44" filter="url(#glowSoft)"/>
  <ellipse cx="1000" cy="856" rx="220" ry="70" fill="url(#riverMistGlow)"/>
  <path d="M 480 960 L 590 960 L 568 1194 L 445 1194 Z" fill="#3a5d6c" opacity="0.42"/>
  <path d="M 1410 960 L 1525 960 L 1555 1194 L 1435 1194 Z" fill="#3a5d6c" opacity="0.42"/>
  <path d="M 655 920 Q 695 950 715 995 Q 695 1045 655 1025 Q 635 975 655 920 Z" fill="#a17b63" opacity="0.30"/>
  <path d="M 1260 920 Q 1300 950 1310 995 Q 1285 1042 1255 1022 Q 1240 975 1260 920 Z" fill="#a3965e" opacity="0.30"/>
  <path d="M 555 928 Q 700 955 835 930 Q 750 995 565 975 Z" fill="#4f7473" opacity="0.32"/>
  <path d="M 1135 930 Q 1295 955 1445 928 Q 1415 985 1210 990 Z" fill="#4f7473" opacity="0.32"/>
  <path d="M 555 975 Q 1000 1130 1445 975 Q 1000 1178 555 975 Z" fill="#2c4f61" opacity="0.26"/>
  ${[
    [950, 846, 102, 3.5, '#f2f7f0', 0.65],
    [932, 868, 138, 4.5, '#e2f2ee', 0.56],
    [970, 892, 155, 5, '#d2eceb', 0.52],
    [890, 918, 165, 5.5, '#c5e8e8', 0.45],
    [1025, 938, 175, 6, '#d6f0ed', 0.48],
    [815, 962, 185, 6, '#add9de', 0.42],
    [1090, 976, 155, 5.5, '#a0d0d8', 0.4],
    [660, 1000, 220, 7, '#8ec6cf', 0.34],
    [1185, 1012, 210, 7, '#86c0ca', 0.34],
    [910, 1034, 270, 8, '#8ec6cf', 0.36],
    [520, 1062, 215, 8, '#6da6b6', 0.3],
    [1285, 1072, 235, 8, '#6ca5b5', 0.3],
    [735, 1102, 270, 9, '#7bb4c2', 0.28],
    [1125, 1130, 240, 9, '#69a0b2', 0.28],
    [880, 1162, 310, 10, '#6199ac', 0.32],
  ]
    .map(
      ([rx, ry, rw, rh, col, op]) =>
        `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="${f(rh / 2)}" fill="${col}" opacity="${op}"/>`
    )
    .join('')}
  <path d="M 0 970 Q 190 990 420 1005 L 420 1194 L 0 1194 Z" fill="#2c4e5f" opacity="0.5"/>
  <path d="M 1570 1005 Q 1790 990 2000 970 L 2000 1194 L 1570 1194 Z" fill="#2c4e5f" opacity="0.5"/>
</g>`)

// 7. MIDGROUND BANKS & TREES
add(`<g id="07_Banks_Midground">
  <path d="M 520 872 Q 670 842 872 868 Q 925 878 905 896 Q 825 930 520 936 Z" fill="#899d65"/>
  <path d="M 545 918 Q 715 900 848 910 L 822 936 Q 668 948 545 944 Z" fill="#6f6556"/>
  <path d="M 800 858 Q 890 856 938 874 Q 895 892 805 890 Z" fill="#9fae72"/>
  ${pineTree(615, 882, 128, 70, '#446656', '#6b8e78')}
  ${roundTree(696, 892, 66, 72, '#bd7c56', '#8c4f41', '#dd9d6a')}
  ${roundTree(778, 886, 44, 42, '#c6a35e', '#95763f', '#e1c17a')}
  ${pineTree(816, 876, 76, 42, '#4e705e', '#779780')}

  <path d="M 1068 874 Q 1145 848 1478 868 L 1478 938 Q 1300 948 1135 928 Q 1085 908 1068 874 Z" fill="#829660"/>
  <path d="M 1125 914 Q 1295 898 1468 918 L 1468 944 Q 1288 952 1125 936 Z" fill="#685e51"/>
  <path d="M 1042 878 Q 1130 858 1210 878 Q 1145 894 1042 892 Z" fill="#9cad73"/>
  ${roundTree(1285, 892, 58, 68, '#c9a455', '#96753b', '#e5c573')}
  ${roundTree(1358, 890, 64, 52, '#6d8b5a', '#466346', '#95af70')}
  ${pineTree(1414, 880, 112, 58, '#426455', '#688d78')}
  ${roundTree(1186, 876, 36, 30, '#a7b16f', '#76844f', '#c9cf8a')}
</g>`)

// 8. BRIDGE STRUCTURE (Walkable Sunlit Stone Bridge!)
const stoneColors = ['#c9bdab', '#bdb19e', '#b0a490', '#a39784', '#d1c5b3', '#968b7a', '#b6aa96']
const ashlar = []
for (let rowIdx = 0, y = 400; y < 985; rowIdx++, y += 20) {
  let x = rowIdx % 2 === 0 ? 0 : -24
  while (x < 2000) {
    const bw = randInt(42, 74)
    let col = stoneColors[randInt(0, stoneColors.length - 1)]
    if (y > 780 && rand() < 0.45) col = '#948a7a'
    else if (y < 560 && rand() < 0.45) col = '#ccc0ae'
    ashlar.push(
      `<rect x="${x}" y="${y}" width="${f(bw - 1.5)}" height="18.5" fill="${col}" stroke="#696054" stroke-width="0.9" opacity="0.9"/>`
    )
    x += bw
  }
}

const vColors = ['#e4dac8', '#d9ceb9', '#cdc2ac', '#e8dfd0', '#d3c7b2']
const mainVoussoirs = []
const cxA = 1000
const cyA = 998
for (let i = 0; i < 39; i++) {
  const t1 = Math.PI - (i / 39) * Math.PI
  const t2 = Math.PI - ((i + 1) / 39) * Math.PI
  const x1i = cxA + 466 * Math.cos(t1)
  const y1i = cyA - 494 * Math.sin(t1)
  const x2i = cxA + 466 * Math.cos(t2)
  const y2i = cyA - 494 * Math.sin(t2)
  const x2o = cxA + 510 * Math.cos(t2)
  const y2o = cyA - 536 * Math.sin(t2)
  const x1o = cxA + 510 * Math.cos(t1)
  const y1o = cyA - 536 * Math.sin(t1)
  if (y1i > 990 && y2i > 990) continue
  mainVoussoirs.push(
    `<polygon points="${f(x1i)},${f(y1i)} ${f(x2i)},${f(y2i)} ${f(x2o)},${f(y2o)} ${f(x1o)},${f(y1o)}" fill="${vColors[i % vColors.length]}" stroke="#524b41" stroke-width="1.6"/>`
  )
}

const smallVoussoirs = []
const cxS = 312
const cyS = 916
for (let i = 0; i < 15; i++) {
  const t1 = Math.PI - (i / 15) * Math.PI
  const t2 = Math.PI - ((i + 1) / 15) * Math.PI
  const pts = [
    [cxS + 92 * Math.cos(t1), cyS - 108 * Math.sin(t1)],
    [cxS + 92 * Math.cos(t2), cyS - 108 * Math.sin(t2)],
    [cxS + 114 * Math.cos(t2), cyS - 132 * Math.sin(t2)],
    [cxS + 114 * Math.cos(t1), cyS - 132 * Math.sin(t1)],
  ]
    .map(([px, py]) => `${f(px)},${f(py)}`)
    .join(' ')
  smallVoussoirs.push(
    `<polygon points="${pts}" fill="${vColors[(i + 2) % vColors.length]}" stroke="#524b41" stroke-width="1.3"/>`
  )
}

add(`<g id="08_Bridge_Structure">
  <path d="M 480 990 C 510 660, 725 466, 1000 466 C 1275 466, 1490 660, 1520 990 L 1455 990 C 1425 692, 1235 508, 1000 508 C 765 508, 575 692, 545 990 Z" fill="url(#soffitGrad)"/>
  <path d="M 555 985 C 585 698, 770 512, 1000 512 C 1230 512, 1415 698, 1445 985" fill="none" stroke="#162126" stroke-width="5" opacity="0.62"/>
  <path d="M 192 945 C 195 820, 248 776, 312 776 C 376 776, 428 820, 432 945 L 402 945 C 398 844, 360 806, 312 806 C 264 806, 226 844, 222 945 Z" fill="#29373f"/>
  <path d="M 222 945 C 226 844, 264 806, 312 806 C 360 806, 398 844, 402 945 Z" fill="#3e515c"/>
  <path d="M 226 910 Q 312 895 398 910 L 402 945 L 222 945 Z" fill="#527684" opacity="0.65"/>

  <g clip-path="url(#bridgeMasonryClip)">
    <rect x="0" y="378" width="2000" height="618" fill="url(#stoneWallGrad)"/>
    ${ashlar.join('\n    ')}
  </g>

  <!-- Low sunlit stone parapet coping along the entire walkable deck -->
  <path d="M 0 514 L 490 514 C 555 514, 620 492, 690 458 C 800 404, 905 382, 1000 382 C 1095 382, 1200 404, 1310 458 C 1380 492, 1445 514, 1510 514 L 2000 514 L 2000 538 L 1510 538 C 1445 538, 1380 516, 1310 482 C 1200 428, 1095 406, 1000 406 C 905 406, 800 428, 690 482 C 620 516, 555 538, 490 538 L 0 538 Z" fill="url(#parapetGrad)" stroke="#4c453b" stroke-width="2"/>
  <path d="M 0 514 L 490 514 C 555 514, 620 492, 690 458 C 800 404, 905 382, 1000 382 C 1095 382, 1200 404, 1310 458 C 1380 492, 1445 514, 1510 514 L 2000 514" fill="none" stroke="#efe6d4" stroke-width="2.5" opacity="0.72"/>

  ${mainVoussoirs.join('\n  ')}
  <path d="M 534 982 A 466 494 0 0 1 1466 982" fill="none" stroke="#222d31" stroke-width="4"/>
  <path d="M 490 982 A 510 536 0 0 1 1510 982" fill="none" stroke="#453f36" stroke-width="2.2"/>

  ${smallVoussoirs.join('\n  ')}
  ${stonePier(442, 434, 498, 804, 974)}
  ${stonePier(1506, 1498, 1564, 804, 974)}
</g>`)

// 9. SUBTLE ORGANIC WIND / MESSAGE TRAIL + THREE ANIMAL MESSENGERS!
add(`<g id="09_Messengers_And_Trails">
  <!-- Soft breezy dashed journey arcs connecting the messengers from left court to right guild -->
  <path d="M 492 496 Q 560 484 612 466" fill="none" stroke="#f4ecdc" stroke-width="2.6" stroke-dasharray="10,12" opacity="0.78"/>
  <path d="M 476 410 Q 720 336 942 356" fill="none" stroke="#faf5ea" stroke-width="2.6" stroke-dasharray="10,12" opacity="0.76"/>
  <path d="M 1058 356 Q 1270 336 1510 434" fill="none" stroke="#faf5ea" stroke-width="2.6" stroke-dasharray="10,12" opacity="0.76"/>
  <path d="M 1344 468 Q 1424 488 1502 498" fill="none" stroke="#f4ecdc" stroke-width="2.6" stroke-dasharray="10,12" opacity="0.78"/>

  <!-- Subtle distant companion bird in mountain mist -->
  <path d="M 1185 332 Q 1196 322 1206 330 Q 1216 322 1227 332" fill="none" stroke="#465f66" stroke-width="2.2" stroke-linecap="round" opacity="0.65"/>

  <!-- 1. GALLOPING HORSE COURIER (Left slope, ample headroom beneath ribbon!) -->
  ${drawHorseCourier(678, f(roadY(678) - 4), 0.90, -21)}

  <!-- 2. SOARING MESSENGER BIRD WITH SEALED SCROLL (Center arch crown!) -->
  ${drawMessengerBird(1002, 356, 1.04, -3)}

  <!-- 3. BOUNDING MESSENGER WOLF WITH SCROLL TUBE (Right slope grounded along bridge!) -->
  ${drawMessengerWolf(1278, f(roadY(1278) - 4), 0.96, 22)}
</g>`)

// 10. TOP PARCHMENT BANNER & DSH-BRIDGE TITLE (lifted above bird gracefully!)
add(`<g id="10_Banner_And_Title">
  <path d="M 716 306 Q 1000 206 1284 306 L 1268 340 Q 1000 246 732 340 Z" fill="#2d261e" opacity="0.20" filter="url(#softShadow)"/>
  <path d="M 714 302 Q 1000 202 1286 302 L 1270 336 Q 1000 242 730 336 Z" fill="url(#ribbonParchment)" stroke="#5b4d3b" stroke-width="2.4" stroke-linejoin="round"/>
  <text font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="16" letter-spacing="0.55" fill="#2e3b38">
    <textPath href="#topRibbonTextPath" startOffset="50%" text-anchor="middle">ONE COMMAND &#8226; INTER-HARNESS BRIDGE</textPath>
  </text>

  <text font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="90" letter-spacing="2.2" fill="#f4efe3" opacity="0.92" transform="translate(0,2.5)">
    <textPath href="#titleCurvePath" startOffset="50%" text-anchor="middle">DSH-BRIDGE</textPath>
  </text>
  <text id="Title_Text" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="90" letter-spacing="2.2" fill="#233d44">
    <textPath href="#titleCurvePath" startOffset="50%" text-anchor="middle">DSH-BRIDGE</textPath>
  </text>
</g>`)

// 11. CARTOGRAPHIC CALLOUTS (Pointing to Horse, Bird, and Wolf messengers!)
add(`<g id="11_Callouts">
  <line x1="712" y1="496" x2="778" y2="594" stroke="#2d3836" stroke-width="4.6" stroke-linecap="round"/>
  <line x1="712" y1="496" x2="778" y2="594" stroke="#f5efe2" stroke-width="2.2" stroke-linecap="round"/>
  ${brassPin(712, 496, 8.5)}
  <text x="794" y="622" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#f4efe3" opacity="0.92">Commands</text>
  <text x="794" y="621" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#223638">Commands</text>
  <text x="794" y="650" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#f4efe3" opacity="0.92">&amp; Tasks</text>
  <text x="794" y="649" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#223638">&amp; Tasks</text>

  <line x1="1002" y1="418" x2="1002" y2="554" stroke="#2d3836" stroke-width="4.6" stroke-linecap="round"/>
  <line x1="1002" y1="418" x2="1002" y2="554" stroke="#f5efe2" stroke-width="2.2" stroke-linecap="round"/>
  ${brassPin(1002, 418, 8.5)}
  <text x="1002" y="582" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#f4efe3" opacity="0.92">Chat Session</text>
  <text x="1002" y="581" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#223638">Chat Session</text>
  <text x="1002" y="610" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#f4efe3" opacity="0.92">Messages</text>
  <text x="1002" y="609" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#223638">Messages</text>

  <line x1="1264" y1="490" x2="1208" y2="594" stroke="#2d3836" stroke-width="4.6" stroke-linecap="round"/>
  <line x1="1264" y1="490" x2="1208" y2="594" stroke="#f5efe2" stroke-width="2.2" stroke-linecap="round"/>
  ${brassPin(1264, 490, 8.5)}
  <text x="1196" y="622" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#f4efe3" opacity="0.92">Command</text>
  <text x="1196" y="621" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#223638">Command</text>
  <text x="1196" y="650" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#f4efe3" opacity="0.92">Routing</text>
  <text x="1196" y="649" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="24" fill="#223638">Routing</text>
</g>`)

// 12. LEFT COURT: ASİLZADELER & SULTANLAR (OpenCode, Claude, Codex as Human Nobles!)
add(`<g id="12_Client_Harnesses_Nobles">
  <!-- Subtle warm sandstone terrace base under the nobles -->
  <path d="M 48 674 L 516 674 L 516 710 L 48 710 Z" fill="#dfd3bc" stroke="#5b4d3b" stroke-width="2"/>
  <path d="M 42 666 L 522 666 L 516 678 L 48 678 Z" fill="#efe6d4" stroke="#5b4d3b" stroke-width="1.8"/>

  <!-- Floating royal heading above Sultan -->
  <text x="278" y="348" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="33" letter-spacing="1.4" fill="#243129" opacity="0.52">HARNESSES</text>
  <text x="278" y="345" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="33" letter-spacing="1.4" fill="#f8f2e4">HARNESSES</text>
  <path d="M 150 356 L 406 356 Q 416 356 416 368 L 416 382 Q 416 394 406 394 L 150 394 Q 140 394 140 382 L 140 368 Q 140 356 150 356 Z" fill="url(#headerPlaqueGrad)" stroke="#d2b682" stroke-width="1.8"/>
  <text x="278" y="383" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="21" letter-spacing="0.9" fill="#f6f0e3">CLIENT HARNESSES</text>

  <!-- Subtle warm sunlit halo framing the royal trio against the mountain trees -->
  <ellipse cx="278" cy="560" rx="220" ry="130" fill="#fbf5e6" opacity="0.34" filter="url(#glowSoft)"/>

  <!-- 3 NOBLE CHARACTERS STANDING ON THE BRIDGE TERRACE -->
  ${drawVizierOpenCode(132, 668, 0.94)}
  ${drawBeyCodex(420, 668, 0.94)}
  ${drawSultanClaude(276, 668, 0.99)}

  <!-- Nameplates neatly carved on the terrace edge -->
  <rect x="82" y="676" width="102" height="25" rx="6" fill="#f7f0e0" stroke="#5b4d3b" stroke-width="1.4"/>
  <text x="133" y="694" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="16" fill="#2c261f">OpenCode</text>
  <rect x="228" y="676" width="96" height="25" rx="6" fill="#f7f0e0" stroke="#5b4d3b" stroke-width="1.4"/>
  <text x="276" y="694" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="16" fill="#2c261f">Claude</text>
  <rect x="374" y="676" width="92" height="25" rx="6" fill="#f7f0e0" stroke="#5b4d3b" stroke-width="1.4"/>
  <text x="420" y="694" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="16" fill="#2c261f">Codex</text>

  <!-- Bottom curved parchment ribbon -->
  <path d="M 46 706 Q 287 780 528 706 L 518 750 Q 287 824 56 750 Z" fill="#2a2219" opacity="0.22" filter="url(#softShadow)"/>
  <path d="M 46 700 Q 287 776 528 700 L 518 744 Q 287 820 56 744 Z" fill="url(#ribbonParchment)" stroke="#5b4d3b" stroke-width="2.4" stroke-linejoin="round"/>
  <text font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="15.8" letter-spacing="0.2" fill="#2a261f">
    <textPath href="#botRibbonTextPath" startOffset="50%" text-anchor="middle">Sends Commands &#8226; Assigns Tasks &#8226; Accesses Chats</textPath>
  </text>
</g>`)

// 13. RIGHT GUILD: ASKER & İŞÇİLER (DeepSeek Harness Soldiers, Craftsman & Worker!)
add(`<g id="13_DeepSeek_Harness_Guild">
  <!-- Tall Fortress Standard / Banner flying REAL OFFICIAL DEEPSEEK WHALE! -->
  <g id="DSH_Fortress_Banner">
    <line x1="1736" y1="304" x2="1736" y2="668" stroke="#4f3b28" stroke-width="7.5" stroke-linecap="round"/>
    <circle cx="1736" cy="298" r="8" fill="url(#brassGrad)" stroke="#4c3b20" stroke-width="1.8"/>
    <!-- Crossbar -->
    <line x1="1682" y1="336" x2="1790" y2="336" stroke="#4f3b28" stroke-width="5.5" stroke-linecap="round"/>
    <!-- Hanging swallowtail cloth standard with gold corner tassels -->
    <path d="M 1690 338 L 1782 338 L 1782 464 L 1736 442 L 1690 464 Z" fill="url(#standardBannerGrad)" stroke="#d2b682" stroke-width="3"/>
    <circle cx="1690" cy="469" r="5" fill="url(#brassGrad)" stroke="#4c3b20" stroke-width="1.2"/>
    <circle cx="1782" cy="469" r="5" fill="url(#brassGrad)" stroke="#4c3b20" stroke-width="1.2"/>
    <circle cx="1736" cy="390" r="35" fill="#e9f3f1" stroke="#c3a061" stroke-width="2.4"/>
    ${placeDeepSeek(1736, 390, 48, '#1d445d')}
  </g>

  <!-- Header plaque above the guild -->
  <path d="M 1602 276 L 1874 276 Q 1886 276 1886 288 L 1886 306 Q 1886 318 1874 318 L 1602 318 Q 1590 318 1590 306 L 1590 288 Q 1590 276 1602 276 Z" fill="url(#headerPlaqueGrad)" stroke="#d2b682" stroke-width="1.8"/>
  <text x="1738" y="305" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="21.5" letter-spacing="0.8" fill="#f6f0e3">DEEPSEEK HARNESS</text>

  <!-- Subtle sunlit terrace halo -->
  <ellipse cx="1738" cy="566" rx="220" ry="125" fill="#eef6f2" opacity="0.32" filter="url(#glowSoft)"/>

  <!-- Warm stone guild terrace floor -->
  <path d="M 1500 674 L 1954 674 L 1954 710 L 1500 710 Z" fill="#dfd3bc" stroke="#5b4d3b" stroke-width="2"/>
  <path d="M 1494 666 L 1960 666 L 1954 678 L 1500 678 Z" fill="#efe6d4" stroke="#5b4d3b" stroke-width="1.8"/>

  <!-- 3 SOLDIER & WORKER CHARACTERS RECEIVING MESSAGES & EXECUTING TASKS -->
  ${drawSoldierDSH(1588, 668, 0.94)}
  ${drawCraftsmanDSH(1736, 668, 0.95)}
  ${drawWorkerDSH(1874, 668, 0.92)}

  <!-- Subtle role plates on terrace edge -->
  <rect x="1540" y="676" width="96" height="24" rx="6" fill="#f7f0e0" stroke="#5b4d3b" stroke-width="1.4"/>
  <text x="1588" y="693" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="14.5" fill="#2c261f">Guard</text>
  <rect x="1684" y="676" width="104" height="24" rx="6" fill="#f7f0e0" stroke="#5b4d3b" stroke-width="1.4"/>
  <text x="1736" y="693" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="14.5" fill="#2c261f">Builder</text>
  <rect x="1828" y="676" width="92" height="24" rx="6" fill="#f7f0e0" stroke="#5b4d3b" stroke-width="1.4"/>
  <text x="1874" y="693" text-anchor="middle" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="14.5" fill="#2c261f">Worker</text>

  <!-- Hanging warm parchment task plaque below the terrace -->
  <rect x="1582" y="718" width="308" height="128" rx="14" fill="url(#parchmentGrad)" stroke="#6f583e" stroke-width="2.6"/>
  ${brassPin(1596, 732, 3.8)}
  ${brassPin(1876, 732, 3.8)}
  ${brassPin(1596, 832, 3.8)}
  ${brassPin(1876, 832, 3.8)}

  <g transform="translate(1608,740)">
    <polyline points="0,4 3,7 9,0" fill="none" stroke="#447363" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="13" y1="4" x2="25" y2="4" stroke="#447363" stroke-width="2.4" stroke-linecap="round"/>
    <polyline points="0,14 3,17 9,10" fill="none" stroke="#447363" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="13" y1="14" x2="25" y2="14" stroke="#447363" stroke-width="2.4" stroke-linecap="round"/>
    <polyline points="0,24 3,27 9,20" fill="none" stroke="#447363" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="13" y1="24" x2="25" y2="24" stroke="#447363" stroke-width="2.4" stroke-linecap="round"/>
  </g>
  <text x="1646" y="760" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="600" font-size="21" fill="#2d2821">Task Execution</text>

  <g transform="translate(1621,787)">
    <path d="M -11 -9 h 20 a 4 4 0 0 1 4 4 v 10 a 4 4 0 0 1 -4 4 h -10 l -7 6 v -6 h -3 a 4 4 0 0 1 -4 -4 v -10 a 4 4 0 0 1 4 -4 z" fill="#4f7f82"/>
  </g>
  <text x="1646" y="795" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="600" font-size="21" fill="#2d2821">Chat Session Access</text>

  <g transform="translate(1621,824)">
    <polygon points="${gearPath(0, 0, 12, 8.4, 8)}" fill="#9c794c"/>
    <circle cx="0" cy="0" r="4.4" fill="#eee5d2"/>
  </g>
  <text x="1646" y="832" font-family="Avenir Next, Helvetica Neue, Arial, sans-serif" font-weight="600" font-size="21" fill="#2d2821">Command Processing</text>
</g>`)

// 14. FOREGROUND BANKS, AUTUMN FOLIAGE, BOULDERS & DARK CORNERS
add(`<g id="14_Foreground_Banks">
  <ellipse cx="18" cy="832" rx="68" ry="62" fill="#b77743"/>
  <ellipse cx="64" cy="852" rx="58" ry="52" fill="#c9964e"/>
  <ellipse cx="108" cy="872" rx="44" ry="38" fill="#d4ab5f"/>
  <ellipse cx="26" cy="804" rx="38" ry="32" fill="#d9a156" opacity="0.65"/>
  <ellipse cx="144" cy="884" rx="32" ry="26" fill="#a88b55"/>

  <path d="M 0 865 Q 130 860 245 894 Q 360 932 432 958 Q 485 978 525 1005 Q 405 1020 345 1058 Q 220 1095 0 1090 Z" fill="url(#bankGrassL)"/>
  <path d="M 0 924 Q 115 928 220 962 Q 335 1002 395 1032 L 340 1068 L 0 1075 Z" fill="#4f694a" opacity="0.65"/>
  <path d="M 110 950 L 175 930 L 265 958 L 325 995 L 300 1022 L 185 1025 L 115 995 Z" fill="#8c8370" stroke="#423f38" stroke-width="2"/>
  <path d="M 175 930 L 265 958 L 245 985 L 160 968 Z" fill="#a89e89"/>
  <path d="M 290 955 L 365 952 L 420 982 L 408 1005 L 325 1002 Z" fill="#7d7564" stroke="#423f38" stroke-width="1.8"/>
  <path d="M 290 955 L 365 952 L 350 974 L 300 972 Z" fill="#9c937f"/>
  <path d="M 480 995 Q 492 970 502 992 Q 515 972 522 996 Q 535 978 540 1000 Z" fill="#3a5244"/>

  <path d="M 2000 888 Q 1860 890 1750 912 Q 1625 940 1560 968 Q 1505 990 1470 1012 Q 1575 1028 1645 1065 Q 1790 1100 2000 1090 Z" fill="url(#bankGrassR)"/>
  <path d="M 2000 945 Q 1865 948 1760 982 Q 1650 1018 1600 1045 L 1660 1080 L 2000 1085 Z" fill="#3a5441" opacity="0.65"/>
  <path d="M 1865 960 L 1795 948 L 1715 975 L 1660 1012 L 1695 1038 L 1815 1036 L 1885 1002 Z" fill="#827a68" stroke="#3c3932" stroke-width="2"/>
  <path d="M 1795 948 L 1715 975 L 1735 998 L 1815 980 Z" fill="#9f9782"/>
  <path d="M 1695 968 L 1620 964 L 1572 992 L 1588 1015 L 1665 1012 Z" fill="#746d5c" stroke="#3c3932" stroke-width="1.8"/>
  <path d="M 1620 964 L 1695 968 L 1678 986 L 1630 982 Z" fill="#968e7a"/>

  <path d="M 1378 954 L 1455 928 L 1528 962 L 1505 998 L 1408 994 L 1380 974 Z" fill="#6f6a5f" stroke="#393630" stroke-width="2"/>
  <path d="M 1455 928 L 1528 962 L 1495 972 L 1420 956 Z" fill="#928b7c"/>
  <path d="M 476 962 L 545 930 L 622 954 L 605 994 L 496 998 Z" fill="#767064" stroke="#393630" stroke-width="2"/>
  <path d="M 476 962 L 545 930 L 580 956 L 505 972 Z" fill="#989182"/>

  <path d="M 0 1010 Q 95 1020 155 1072 Q 215 1122 275 1142 Q 335 1158 380 1194 L 0 1194 Z" fill="#1e3540"/>
  <path d="M 210 1140 Q 225 1095 232 1140 Q 252 1085 260 1144 Q 282 1098 286 1150 Q 308 1110 315 1158 Z" fill="#1e3540"/>
  <path d="M 0 985 Q 15 960 28 992 Q 44 965 55 1004 Q 72 978 82 1015 Z" fill="#253e49"/>

  <path d="M 2000 1002 Q 1900 1012 1835 1068 Q 1770 1118 1685 1138 Q 1585 1158 1480 1194 L 2000 1194 Z" fill="#1e3540"/>
  <path d="M 1680 1145 Q 1692 1092 1705 1142 Q 1720 1086 1732 1140 Q 1748 1095 1758 1138 Z" fill="#1e3540"/>
  <path d="M 1890 1015 Q 1908 972 1924 1008 Q 1945 965 1962 1005 Q 1982 970 1998 1004 Z" fill="#223b45"/>
</g>`)

add('</svg>')

const svg = parts.join('\n') + '\n'
writeFileSync(OUT_SVG, svg, 'utf8')
console.log(`wrote docs/bridge.svg (${Math.round(svg.length / 1024)} KB)`)

#!/usr/bin/env node
/**
 * Fills `lat` / `lon` of the places that have an INSEE code and no coordinates yet, from the
 * commune centres of the national API (geo.api.gouv.fr). Only INSEE codes are sent, never a name.
 *
 *   node scripts/geocode.mjs            data/tree.json (backed up first into data/backups/)
 *   node scripts/geocode.mjs <file>     that file, without a backup
 *
 * Places without an INSEE code (abroad, a front, a ship…) get their coordinates by hand. Problems
 * are printed as JSON paths, never as the values themselves.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseTree } from '../src/model/schema.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const defaultFile = join(root, 'data/tree.json')
const file = process.argv[2] ?? defaultFile
if (!existsSync(file)) {
  console.error(`[geocode] ${file}: no such file`)
  process.exit(1)
}

const text = readFileSync(file, 'utf8')
// The raw JSON, not the parsed tree: keys keep their order and no default value is written.
const tree = JSON.parse(text)

/** Every place object of the tree, with its path. */
function* places(node, path) {
  if (Array.isArray(node)) {
    for (const [i, item] of node.entries()) yield* places(item, `${path}[${i}]`)
  } else if (node && typeof node === 'object') {
    if (node.place && typeof node.place === 'object') yield [node.place, `${path}.place`]
    for (const [key, value] of Object.entries(node)) if (key !== 'place') yield* places(value, path ? `${path}.${key}` : key)
  }
}

const todo = [...places(tree, '')].filter(([p]) => p.insee && p.lat === undefined)
const codes = [...new Set(todo.map(([p]) => p.insee))]
if (!codes.length) {
  console.log('[geocode] nothing to do: every place with an INSEE code has its coordinates')
  process.exit(0)
}

/** The centre of a commune, current or merged since (commune déléguée, associée). */
async function centre(code) {
  for (const query of ['', '&type=commune-actuelle,commune-deleguee,commune-associee,arrondissement-municipal']) {
    const res = await fetch(`https://geo.api.gouv.fr/communes/${encodeURIComponent(code)}?fields=centre${query}`)
    if (!res.ok) continue
    const body = await res.json()
    const commune = Array.isArray(body) ? body[0] : body
    const [lon, lat] = commune?.centre?.coordinates ?? []
    if (typeof lat === 'number' && typeof lon === 'number') return { lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4 }
  }
  return null
}

const found = new Map()
for (const code of codes) found.set(code, await centre(code))

let filled = 0
const missed = []
for (const [place, path] of todo) {
  const c = found.get(place.insee)
  if (!c) { missed.push(path); continue }
  place.lat = c.lat
  place.lon = c.lon
  filled++
}

const out = JSON.stringify(tree, null, 2) + (text.endsWith('\n') ? '\n' : '')
const { issues } = parseTree(JSON.parse(out))
if (issues.length) {
  console.error(`[geocode] the result would not validate, nothing written:\n  ${issues.join('\n  ')}`)
  process.exit(1)
}
if (filled) {
  if (file === defaultFile) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
    mkdirSync(join(root, 'data/backups'), { recursive: true })
    copyFileSync(file, join(root, `data/backups/tree-${stamp}.json`))
  }
  writeFileSync(file, out)
}
console.log(`[geocode] ${filled} place(s) located from ${codes.length - [...found.values()].filter((c) => !c).length} commune(s)`)
if (missed.length) console.error(`[geocode] no commune found for ${missed.length} place(s), to locate by hand:\n  ${missed.join('\n  ')}`)

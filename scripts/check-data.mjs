#!/usr/bin/env node
/**
 * Validates a tree file against the schema (`src/model/schema.ts`).
 *
 *   node scripts/check-data.mjs            data/tree.json if present, and the demo tree
 *   node scripts/check-data.mjs <file>     that file
 *
 * Problems are printed as paths and messages only, never as the values themselves.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseTree } from '../src/model/schema.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const files = process.argv[2]
  ? [process.argv[2]]
  : [join(root, 'data/tree.json'), join(root, 'public/demo/tree.json')].filter(existsSync)

let failed = false
for (const file of files) {
  let raw
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    console.error(`[check-data] ${file}: not valid JSON (${e.message})`)
    failed = true
    continue
  }
  const { tree, issues } = parseTree(raw)
  if (tree) {
    console.log(`[check-data] ${file}: ok (${tree.persons.length} persons, ${tree.unions.length} unions, ${tree.sources.length} sources)`)
  } else {
    console.error(`[check-data] ${file}: ${issues.length} problem(s)\n  ${issues.join('\n  ')}`)
    failed = true
  }
}
process.exit(failed ? 1 : 0)

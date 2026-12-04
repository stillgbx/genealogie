#!/usr/bin/env node
/**
 * Personal data safeguard: refuses a commit that would leak the real family.
 *
 * Three rules, checked on what is about to be versioned:
 *  1. nothing under `data/` except its README, even force-added;
 *  2. no surname of the real tree (`data/tree.json`), matched as a whole word, case-sensitive;
 *  3. no value of `.private-denylist` (gitignored; one literal per line, or `re:<regex>`, `#` comments):
 *     given names of the living, communes, anything else worth protecting.
 *
 * Without `data/tree.json` and `.private-denylist`, only rule 1 applies.
 *
 *   node scripts/check-private.mjs            the whole tracked repo
 *   node scripts/check-private.mjs --staged   the lines added by the commit in preparation (pre-commit)
 *   node scripts/check-private.mjs --message <file>   the commit message (commit-msg)
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = process.env.GENEALOGIE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..')
const rules = []

const listFile = join(root, '.private-denylist')
if (existsSync(listFile)) {
  for (const raw of readFileSync(listFile, 'utf8').split(/\r?\n/)) {
    const l = raw.trim()
    if (!l || l.startsWith('#')) continue
    rules.push(l.startsWith('re:') ? new RegExp(l.slice(3), 'u') : { test: (s) => s.includes(l) })
  }
}

const treeFile = join(root, 'data/tree.json')
if (existsSync(treeFile)) {
  try {
    const surnames = new Set(JSON.parse(readFileSync(treeFile, 'utf8')).persons?.map((p) => p.surname?.trim()).filter((s) => s && s.length > 2))
    for (const s of surnames) {
      rules.push(new RegExp(`(?<![\\p{L}\\p{N}])${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u'))
    }
  } catch {
    console.error('[check-private] data/tree.json is unreadable: fix it before committing (npm run check:data)')
    process.exit(1)
  }
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
const isData = (f) => f.startsWith('data/') && f !== 'data/README.md'
const found = []
const scan = (where, text) => text.split(/\r?\n/).forEach((line, i) => {
  if (rules.some((r) => r.test(line))) found.push(`${where}:${i + 1}`)
})

const mode = process.argv[2] ?? '--all'
if (mode === '--message') {
  scan('commit message', readFileSync(process.argv[3], 'utf8'))
} else if (mode === '--staged') {
  for (const f of git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean)) {
    if (isData(f)) found.push(`${f} (data/ is never versioned)`)
    else if (rules.some((r) => r.test(f))) found.push(`${f} (file name)`)
  }
  let file = '?'
  for (const line of git('diff', '--cached', '-U0', '--no-color', '--no-ext-diff').split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(6)
    else if (line.startsWith('+') && rules.some((r) => r.test(line.slice(1)))) found.push(file)
  }
} else {
  for (const f of git('ls-files', '-z').split('\0').filter(Boolean)) {
    if (isData(f)) {
      found.push(`${f} (data/ is never versioned)`)
      continue
    }
    if (rules.some((r) => r.test(f))) found.push(`${f} (file name)`)
    const buf = readFileSync(join(root, f))
    if (!buf.subarray(0, 8000).includes(0)) scan(f, buf.toString('utf8'))
  }
  if (!found.length) console.log(`[check-private] ok (${rules.length} rule(s) besides data/)`)
}

if (found.length) {
  // The place is named, never the value: this output may end up in a log.
  console.error(`[check-private] personal data found:\n  ${[...new Set(found)].join('\n  ')}`)
  process.exit(1)
}

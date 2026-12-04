// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = fileURLToPath(new URL('./check-private.mjs', import.meta.url))
let repo: string

const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
const write = (file: string, text: string) => {
  mkdirSync(join(repo, file, '..'), { recursive: true })
  writeFileSync(join(repo, file), text)
}
const check = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, GENEALOGIE_ROOT: repo } })

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'genealogie-check-'))
  git('init', '-q')
  // The real tree of this throwaway repository: an invented surname, like everything versioned here.
  write('data/tree.json', JSON.stringify({ persons: [{ id: 'a', surname: 'Zzyzxtest' }] }))
  write('.private-denylist', '# comment\nBourg-Secret\nre:\\b0[67]\\d{8}\\b\n')
})
afterEach(() => rmSync(repo, { recursive: true, force: true }))

describe('check-private --staged', () => {
  it('lets ordinary changes through', () => {
    write('src/a.ts', 'export const a = 1\n')
    git('add', 'src/a.ts')
    expect(check('--staged').status).toBe(0)
  })

  it('refuses a surname of the real tree, without printing it', () => {
    write('README.md', 'Arbre de la famille Zzyzxtest\n')
    git('add', 'README.md')
    const r = check('--staged')
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('README.md')
    expect(r.stderr).not.toContain('Zzyzxtest')
  })

  it('matches surnames as whole words only', () => {
    write('a.txt', 'Zzyzxtesting\n')
    git('add', 'a.txt')
    expect(check('--staged').status).toBe(0)
  })

  it('refuses denylist literals and patterns', () => {
    write('a.txt', 'né à Bourg-Secret\n')
    git('add', 'a.txt')
    expect(check('--staged').status).toBe(1)
    git('rm', '-q', '--cached', 'a.txt')
    write('b.txt', 'tel 0612345678\n')
    git('add', 'b.txt')
    expect(check('--staged').status).toBe(1)
  })

  it('refuses anything under data/, even force-added', () => {
    write('data/media/photo.txt', 'x\n')
    git('add', '-f', 'data/media/photo.txt')
    const r = check('--staged')
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('data/ is never versioned')
  })
})

describe('check-private, other modes', () => {
  it('checks a commit message', () => {
    write('msg.txt', 'Ajoute la branche Zzyzxtest\n')
    expect(check('--message', join(repo, 'msg.txt')).status).toBe(1)
    write('msg.txt', 'Ajoute la recherche\n')
    expect(check('--message', join(repo, 'msg.txt')).status).toBe(0)
  })

  it('scans the whole tracked tree', () => {
    write('doc.md', 'ligne\nBourg-Secret\n')
    git('add', 'doc.md')
    const r = check('--all')
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('doc.md:2')
  })
})

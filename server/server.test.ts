// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHandler } from './app'
import type { System } from './system'
import { initialStatus, normalizeStatus, parseCommits, STALE_MS } from './update'
import { checkLogin, deleteUser, hashPassword, LoginGuard, readUsers, saveUser, sessionToken, sessionUser, verifyPassword } from './auth'

const SECRET = 'test-secret'

describe('auth', () => {
  it('hashes and verifies a password', async () => {
    const hash = await hashPassword('correct horse')
    expect(await verifyPassword('correct horse', hash)).toBe(true)
    expect(await verifyPassword('wrong horse', hash)).toBe(false)
  })

  it('accepts a session until it expires, the account goes or its password changes', async () => {
    const users = { users: [{ name: 'Alice', password: await hashPassword('secret-1') }] }
    const token = sessionToken(SECRET, users.users[0]!, 0)
    expect(sessionUser(SECRET, token, users, 1000)).toBe('Alice')
    expect(sessionUser('other-secret', token, users, 1000)).toBeNull()
    expect(sessionUser(SECRET, token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), users, 1000)).toBeNull()
    expect(sessionUser(SECRET, token, users, 31 * 86_400_000)).toBeNull()
    expect(sessionUser(SECRET, token, { users: [] }, 1000)).toBeNull()
    expect(sessionUser(SECRET, token, { users: [{ name: 'Alice', password: await hashPassword('secret-2') }] }, 1000)).toBeNull()
  })

  it('signs in whatever the case of the name', async () => {
    const users = { users: [{ name: 'Alice', password: await hashPassword('secret-1') }] }
    expect((await checkLogin(users, ' alice ', 'secret-1'))?.name).toBe('Alice')
    expect(await checkLogin(users, 'alice', 'secret-2')).toBeNull()
    expect(await checkLogin(users, 'bob', 'secret-1')).toBeNull()
  })

  it('locks an address after repeated failures', () => {
    let now = 0
    const guard = new LoginGuard(3, 1000, () => now)
    for (let i = 0; i < 3; i++) guard.fail('a')
    expect(guard.lockedUntil('a')).toBe(1000)
    expect(guard.lockedUntil('b')).toBeNull()
    now = 1001
    expect(guard.lockedUntil('a')).toBeNull()
  })
})

describe('update helpers', () => {
  it('reads git log lines and recognises an interrupted update', () => {
    expect(parseCommits('abc\x1fFix it\x1f2026-01-02T03:04:05Z\n')).toEqual([{ sha: 'abc', subject: 'Fix it', date: '2026-01-02T03:04:05Z' }])
    const s = initialStatus('abc', 0)
    expect(normalizeStatus(s, 1000).state).toBe('running')
    expect(normalizeStatus(s, STALE_MS + 1)).toMatchObject({ state: 'failed', failedStep: 'fetch' })
  })
})

/** A system that records the update requests, in place of git and the supervisor. */
const updates: number[] = []
const system: System = {
  version: async (refresh) => ({ supervised: true, running: { sha: 'abc', subject: 'Now', date: '' }, available: refresh ? [] : null, error: null }),
  status: async () => null,
  update: async () => {
    updates.push(Date.now())
    return updates.length > 1 ? { refused: 'running' } : { status: initialStatus('abc', 0) }
  },
}

describe('server', () => {
  let dir: string
  let server: Server
  let base: string

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'genealogie-server-'))
    const dist = join(dir, 'dist')
    const data = join(dir, 'data')
    mkdirSync(join(dist, 'assets'), { recursive: true })
    mkdirSync(join(data, 'media'), { recursive: true })
    writeFileSync(join(dist, 'index.html'), '<!DOCTYPE html><title>app</title>')
    writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)')
    mkdirSync(join(dist, 'icons'))
    writeFileSync(join(dist, 'icons', 'icon.svg'), '<svg/>')
    writeFileSync(join(dist, 'manifest.webmanifest'), '{}')
    writeFileSync(join(data, 'tree.json'), '{"version":1}')
    writeFileSync(join(data, 'media', 'photo.jpg'), 'jpg')
    writeFileSync(join(data, 'backup.json'), '{}')
    const usersFile = join(data, 'users.json')
    await saveUser(usersFile, 'alice', 'secret-1')
    const handle = createHandler({ distDir: dist, dataDir: data, usersFile, secret: SECRET, trustProxy: false, system })
    server = createServer((req, res) => void handle(req, res))
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const get = (path: string, cookie?: string, accept = 'text/html') =>
    fetch(base + path, { redirect: 'manual', headers: { accept, ...(cookie ? { cookie } : {}) } })
  const login = (name: string, password: string, next = '/person/x') => fetch(`${base}/login`, {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ name, password, next }),
  })

  it('sends a visitor to the sign-in page, and refuses the data', async () => {
    const page = await get('/person/x?y=1')
    expect(page.status).toBe(303)
    expect(page.headers.get('location')).toBe('/login?next=%2Fperson%2Fx%3Fy%3D1')
    expect((await get('/data/tree.json', undefined, 'application/json')).status).toBe(401)
    expect((await get('/login')).status).toBe(200)
  })

  it('serves the manifest and the icons without a session, nothing else', async () => {
    const manifest = await get('/manifest.webmanifest', undefined, '*/*')
    expect(manifest.status).toBe(200)
    expect(manifest.headers.get('content-type')).toContain('application/manifest+json')
    expect((await get('/icons/icon.svg', undefined, '*/*')).status).toBe(200)
    expect((await get('/icons/..%2Findex.html', undefined, '*/*')).status).toBe(401)
    expect((await get('/assets/app.js', undefined, '*/*')).status).toBe(401)
  })

  it('refuses a wrong password', async () => {
    const res = await login('alice', 'nope')
    expect(res.status).toBe(401)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('opens a session, then serves the app, the tree and its media only', async () => {
    const res = await login('alice', 'secret-1')
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/person/x')
    const cookie = res.headers.get('set-cookie')!.split(';')[0]!
    expect(res.headers.get('set-cookie')).toContain('HttpOnly')

    expect(await (await get('/person/x', cookie)).text()).toContain('<title>app</title>')
    expect((await get('/assets/app.js', cookie)).headers.get('cache-control')).toContain('immutable')
    expect(await (await get('/data/tree.json', cookie)).text()).toBe('{"version":1}')
    expect((await get('/data/media/photo.jpg', cookie)).status).toBe(200)
    expect((await get('/data/users.json', cookie)).status).toBe(404)
    expect((await get('/data/backup.json', cookie)).status).toBe(404)
    expect((await get('/data/media/../users.json', cookie)).status).toBe(404)
    expect((await get('/data/media/..%2Fusers.json', cookie)).status).toBe(404)
    expect((await get('/data/media/..%5Cusers.json', cookie)).status).toBe(404)
    expect(await (await get('/auth/me', cookie)).json()).toEqual({ name: 'alice' })
  })

  it('shows the version and starts an update for a signed-in account only', async () => {
    expect((await get('/api/system/version', undefined, 'application/json')).status).toBe(401)
    expect((await fetch(`${base}/api/system/update`, { method: 'POST' })).status).toBe(401)
    const cookie = (await login('alice', 'secret-1')).headers.get('set-cookie')!.split(';')[0]!
    expect(await (await get('/api/system/version?refresh=1', cookie)).json()).toMatchObject({ running: { sha: 'abc' }, available: [] })
    expect(await (await get('/api/system/update', cookie)).json()).toEqual({ status: null })
    const post = (origin?: string) => fetch(`${base}/api/system/update`, { method: 'POST', headers: { cookie, ...(origin ? { origin } : {}) } })
    expect((await post('https://evil.example.org')).status).toBe(403)
    expect(updates).toHaveLength(0)
    expect((await post()).status).toBe(202)
    expect((await post()).status).toBe(409)
  })

  it('keeps the pruned links of each account apart', async () => {
    expect((await get('/api/prefs', undefined, 'application/json')).status).toBe(401)
    const cookie = (await login('alice', 'secret-1')).headers.get('set-cookie')!.split(';')[0]!
    expect(await (await get('/api/prefs', cookie)).json()).toEqual({ cuts: [] })
    const put = (body: string, origin?: string) => fetch(`${base}/api/prefs`, { method: 'PUT', body, headers: { cookie, 'content-type': 'application/json', ...(origin ? { origin } : {}) } })
    const prefs = { cuts: [{ person: 'p1', union: 'u1' }], root: 'p2', view: { lineage: true, collaterals: 2, sides: false, unverified: true }, display: { locale: '', appearance: 'dark', theme: 'dracula', layoutOrder: 'hourglass', layoutDirection: 'right' } }
    expect((await put(JSON.stringify(prefs), 'https://evil.example.org')).status).toBe(403)
    expect((await put('{"cuts":[{"person":1}]}')).status).toBe(400)
    expect((await put('not json')).status).toBe(400)
    expect((await put(JSON.stringify(prefs))).status).toBe(200)
    expect(await (await get('/api/prefs', cookie)).json()).toEqual(prefs)
    // Not served as a file of data/.
    expect((await get('/data/prefs/alice.json', cookie)).status).toBe(404)
  })

  it('goes back only to a page of the site', async () => {
    expect((await login('alice', 'secret-1', '//evil.example.org')).headers.get('location')).toBe('/')
  })

  it('closes the sessions of a removed account', async () => {
    const cookie = (await login('alice', 'secret-1')).headers.get('set-cookie')!.split(';')[0]!
    await deleteUser(join(dir, 'data', 'users.json'), 'alice')
    expect((await readUsers(join(dir, 'data', 'users.json'))).users).toEqual([])
    expect((await get('/data/tree.json', cookie, 'application/json')).status).toBe(401)
  })
})

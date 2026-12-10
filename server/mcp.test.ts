// @vitest-environment node
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { auth, Client, StreamableHTTPClientTransport, type OAuthClientMetadata, type OAuthClientProvider, type VersionNegotiationMode } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHandler } from './app'
import { saveUser } from './auth'

// `/mcp` served by the home server over the demo tree, reached through the real OAuth flow of the
// client SDK (discovery, registration, PKCE, code exchange), the sign-in form posted instead of
// filled in a browser.

const LOGIN = { name: 'Alice', password: 'correct horse battery' }
const REDIRECT = 'http://127.0.0.1:1/callback'

type Saved<T extends keyof OAuthClientProvider> = Parameters<Extract<OAuthClientProvider[T], (arg: never) => unknown>>[0]

class TestProvider implements OAuthClientProvider {
  info?: Saved<'saveClientInformation'>
  saved?: Saved<'saveTokens'>
  verifier = ''
  code: string | null = null
  iss: string | undefined
  private readonly login: { name: string; password: string }
  constructor(login: { name: string; password: string }) { this.login = login }
  get redirectUrl() { return REDIRECT }
  get clientMetadata(): OAuthClientMetadata {
    return { client_name: 'Test', redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }
  }
  clientInformation() { return this.info }
  saveClientInformation(info: Saved<'saveClientInformation'>) { this.info = info }
  tokens() { return this.saved }
  saveTokens(tokens: Saved<'saveTokens'>) { this.saved = tokens }
  saveCodeVerifier(v: string) { this.verifier = v }
  codeVerifier() { return this.verifier }
  async redirectToAuthorization(url: URL) {
    const form = new URLSearchParams(url.searchParams)
    form.set('name', this.login.name)
    form.set('password', this.login.password)
    const res = await fetch(new URL('/oauth/authorize', url), { method: 'POST', body: form, redirect: 'manual' })
    if (res.status !== 302) return
    const back = new URL(res.headers.get('location')!)
    this.code = back.searchParams.get('code')
    this.iss = back.searchParams.get('iss') ?? undefined
  }
}

async function signIn(serverUrl: URL, login = LOGIN): Promise<TestProvider | null> {
  const provider = new TestProvider(login)
  if (await auth(provider, { serverUrl }) !== 'REDIRECT') throw new Error('expected a redirect')
  if (!provider.code) return null
  await auth(provider, { serverUrl, authorizationCode: provider.code, ...(provider.iss ? { iss: provider.iss } : {}) })
  return provider
}

let dir: string
let server: Server
let base: string
let mcpUrl: URL
let usersFile: string
let provider: TestProvider

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'genealogie-mcp-'))
  const dataDir = join(dir, 'data')
  mkdirSync(join(dataDir, 'prefs'), { recursive: true })
  copyFileSync(resolve(import.meta.dirname, '../public/demo/tree.json'), join(dataDir, 'tree.json'))
  usersFile = join(dataDir, 'users.json')
  await saveUser(usersFile, LOGIN.name, LOGIN.password)
  const handle = createHandler({ distDir: join(dir, 'dist'), dataDir, usersFile, secret: 'test-secret', trustProxy: false })
  server = createServer((req, res) => void handle(req, res))
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  mcpUrl = new URL('/mcp', base)
  provider = (await signIn(mcpUrl))!
})
afterAll(() => {
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

const text = (r: { content: unknown }) => (r.content as { text: string }[])[0]!.text
const data = (r: { content: unknown }) => JSON.parse(text(r)) as unknown

describe.each<[string, VersionNegotiationMode]>([['2025', 'legacy'], ['2026-07-28', { pin: '2026-07-28' }]])('MCP (%s)', (_label, mode) => {
  let client: Client
  beforeAll(async () => {
    client = new Client({ name: 'test', version: '0' }, { versionNegotiation: { mode } })
    await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider }))
  })
  afterAll(async () => { await client.close() })

  it('exposes read-only tools', async () => {
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['get_ancestors', 'get_descendants', 'get_person', 'get_tree_overview', 'search_persons'])
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true)
  })

  it('gives the overview of the tree', async () => {
    const r = data(await client.callTool({ name: 'get_tree_overview', arguments: {} })) as { root: { id: string }; persons: number }
    expect(r.root.id).toBe('claire')
    expect(r.persons).toBe(18)
  })

  it('finds a person whatever the accents and the case', async () => {
    const r = data(await client.callTool({ name: 'search_persons', arguments: { query: 'EMILE demo' } })) as { id: string }[]
    expect(r.map((p) => p.id)).toEqual(['emile'])
  })

  it('reads a person with family and sources', async () => {
    const r = data(await client.callTool({ name: 'get_person', arguments: { id: 'claire' } })) as { parents: unknown[]; sources: { id: string }[] }
    expect(r.parents.length).toBeGreaterThan(0)
    expect(r.sources.length).toBeGreaterThan(0)
    const missing = await client.callTool({ name: 'get_person', arguments: { id: 'nobody' } })
    expect(missing.isError).toBe(true)
  })

  it('numbers the ancestors and walks down to the descendants', async () => {
    const up = data(await client.callTool({ name: 'get_ancestors', arguments: {} })) as { sosa: number; id: string }[]
    expect(up[0]).toMatchObject({ sosa: 1, id: 'claire' })
    expect(up.some((a) => a.sosa === 2)).toBe(true)
    const down = data(await client.callTool({ name: 'get_descendants', arguments: { id: 'auguste', generations: 5 } })) as { id: string }[]
    expect(down.map((d) => d.id)).toContain('claire')
  })
})

describe('OAuth', () => {
  const register = async () => {
    const res = await fetch(`${base}/oauth/register`, { method: 'POST', body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: 'Test' }) })
    return ((await res.json()) as { client_id: string }).client_id
  }
  const authorize = (clientId: string, extra: Record<string, string> = {}) => new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: 'a'.repeat(43), code_challenge_method: 'S256', state: 's', ...extra,
  })

  it('asks for a token, and says where to get one', async () => {
    const res = await fetch(mcpUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain(`resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`)
    const bad = await fetch(mcpUrl, { method: 'POST', headers: { Authorization: 'Bearer forged' } })
    expect(bad.headers.get('www-authenticate')).toContain('error="invalid_token"')
  })

  it('does not take the session cookie for a token', async () => {
    const res = await fetch(mcpUrl, { method: 'POST', headers: { Cookie: 'genealogie_session=x' }, body: '{}' })
    expect(res.status).toBe(401)
  })

  it('refuses a wrong password without going back to the client', async () => {
    expect(await signIn(mcpUrl, { name: LOGIN.name, password: 'wrong password' })).toBeNull()
  })

  it('sends nothing to an undeclared return address', async () => {
    const res = await fetch(`${base}/oauth/authorize?${authorize(await register(), { redirect_uri: 'https://attacker.example.org/cb' })}`, { redirect: 'manual' })
    expect(res.status).toBe(400)
    expect(res.headers.get('location')).toBeNull()
  })

  it('refuses plain PKCE and a forged client', async () => {
    const plain = await fetch(`${base}/oauth/authorize?${authorize(await register(), { code_challenge_method: 'plain' })}`, { redirect: 'manual' })
    expect(new URL(plain.headers.get('location')!).searchParams.get('error')).toBe('invalid_request')
    const forged = await fetch(`${base}/oauth/authorize?${authorize('eyJyIjpbXX0.forged')}`, { redirect: 'manual' })
    expect(forged.status).toBe(400)
    const reg = await fetch(`${base}/oauth/register`, { method: 'POST', body: JSON.stringify({ redirect_uris: ['http://example.org/cb'] }) })
    expect(reg.status).toBe(400)
  })

  it('rotates the refresh token, and ends the grant when an old one comes back', async () => {
    const p = (await signIn(mcpUrl))!
    const clientId = p.info!.client_id
    const refresh = (token: string) => fetch(`${base}/oauth/token`, {
      method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token, client_id: clientId }),
    })
    const first = p.saved!.refresh_token!
    const r1 = await refresh(first)
    expect(r1.status).toBe(200)
    const second = ((await r1.json()) as { refresh_token: string }).refresh_token
    expect(second).not.toBe(first)
    expect((await refresh(first)).status).toBe(400)
    // The replay ended the grant: the new token is refused too.
    expect((await refresh(second)).status).toBe(400)
  })

  it('ends the access tokens when the password changes', async () => {
    const p = (await signIn(mcpUrl))!
    const call = () => fetch(mcpUrl, { method: 'POST', headers: { Authorization: `Bearer ${p.saved!.access_token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) })
    expect((await call()).status).toBe(200)
    await saveUser(usersFile, LOGIN.name, 'another password')
    expect((await call()).status).toBe(401)
    await saveUser(usersFile, LOGIN.name, LOGIN.password)
    provider = (await signIn(mcpUrl))!
  })

  it('hides what the account pruned', async () => {
    const p = (await signIn(mcpUrl))!
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: p }))
    const before = data(await client.callTool({ name: 'get_tree_overview', arguments: {} })) as { persons: number }
    const claire = data(await client.callTool({ name: 'get_person', arguments: { id: 'claire' } })) as { parents: { id: string }[] }
    const union = (JSON.parse(readFileSync(join(dir, 'data/tree.json'), 'utf8')) as { unions: { id: string; children: { person: string }[] }[] })
      .unions.find((u) => u.children.some((c) => c.person === 'claire'))!
    writeFileSync(join(dir, 'data/prefs/alice.json'), JSON.stringify({ cuts: [{ person: 'claire', union: union.id }] }))
    const after = data(await client.callTool({ name: 'get_tree_overview', arguments: {} })) as { persons: number }
    expect(claire.parents.length).toBeGreaterThan(0)
    expect(after.persons).toBeLessThan(before.persons)
    rmSync(join(dir, 'data/prefs/alice.json'))
    await client.close()
  })

  it('sees the tree from the account\'s reference person', async () => {
    const p = (await signIn(mcpUrl))!
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: p }))
    writeFileSync(join(dir, 'data/prefs/alice.json'), JSON.stringify({ root: 'paul' }))
    const overview = data(await client.callTool({ name: 'get_tree_overview', arguments: {} })) as { root?: { id: string } }
    expect(overview.root?.id).toBe('paul')
    rmSync(join(dir, 'data/prefs/alice.json'))
    await client.close()
  })
})

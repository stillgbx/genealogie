import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { checkLogin, fingerprint, type LoginGuard, readUsers } from './auth.ts'
import { langOf, loginPage, text } from './pages.ts'

// OAuth 2.1 for `/mcp`: the home server is both the resource and its own authorization server, the
// minimum a claude.ai connector asks for (it calls from Anthropic's cloud, hence from the Internet).
// The accounts are those of the app (`data/users.json`); the sign-in page is the app's.
//
// - Clients: dynamic registration (RFC 7591), public clients only (PKCE S256, no secret). Nothing is
//   stored: the client id is the registration itself, signed (redirect addresses and name).
// - Access tokens: signed, 1 h, nothing stored; they carry the account and a fingerprint of its
//   password, so removing the account or changing its password ends them.
// - Refresh tokens: 90 sliding days, rotated at each use; the grant they belong to is kept in
//   `data/oauth-grants.json` (the hash of the current token only). Presenting an old one ends the grant.

const ACCESS_TTL_MS = 60 * 60_000
const REFRESH_TTL_MS = 90 * 86_400_000
const CODE_TTL_MS = 60_000

export interface OAuthConfig {
  secret: string
  usersFile: string
  grantsFile: string
  guard: LoginGuard
  clientOf: (req: IncomingMessage) => string
  isHttps: (req: IncomingMessage) => boolean
  /** A form posted from another site. */
  foreign: (req: IncomingMessage) => boolean
  now?: () => number
}

// --- signed values ------------------------------------------------------------------------------

const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest()
const sha256 = (value: string) => createHash('sha256').update(value).digest('base64url')

/** `<payload>.<signature>`, signed with a key of its own for each purpose: one kind of token is never taken for another. */
function seal(secret: string, purpose: string, payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${body}.${hmac(hmac(secret, `oauth:${purpose}`), body).toString('base64url')}`
}

function unseal(secret: string, purpose: string, token: string): unknown {
  const [body, signature, extra] = token.split('.')
  if (!body || !signature || extra !== undefined) return null
  const expected = hmac(hmac(secret, `oauth:${purpose}`), body)
  const got = Buffer.from(signature, 'base64url')
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString())
  } catch {
    return null
  }
}

const clientSchema = z.object({ r: z.array(z.string()), n: z.string() })
const accessSchema = z.object({ u: z.string(), f: z.string(), e: z.number(), a: z.string() })
const refreshSchema = z.object({ g: z.string() })

// --- grants -------------------------------------------------------------------------------------

const grantSchema = z.object({
  id: z.string(),
  user: z.string(),
  /** Hash of the client id. */
  client: z.string(),
  /** Fingerprint of the account's password when it was granted. */
  print: z.string(),
  resource: z.string(),
  /** Hash of the refresh token in force. */
  token: z.string(),
  expires: z.number(),
})
type Grant = z.infer<typeof grantSchema>
const grantsFileSchema = z.object({ grants: z.array(grantSchema).default([]) })

// --- registration -------------------------------------------------------------------------------

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
/** https, or http to this very machine (a client listening for its own callback). */
function redirectAllowed(uri: string): boolean {
  try {
    const url = new URL(uri)
    return !url.hash && (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname)))
  } catch {
    return false
  }
}
const registrationSchema = z.object({
  redirect_uris: z.array(z.string().max(2000).refine(redirectAllowed)).min(1).max(10),
  client_name: z.string().trim().max(100).optional(),
  token_endpoint_auth_method: z.literal('none').optional(),
})

// --- the server ---------------------------------------------------------------------------------

export function createOAuth(config: OAuthConfig) {
  const now = config.now ?? Date.now
  const codes = new Map<string, { client: string; redirect: string; challenge: string; user: string; resource: string; expires: number }>()

  const origin = (req: IncomingMessage) => `${config.isHttps(req) ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`
  const resourceOf = (req: IncomingMessage) => `${origin(req)}/mcp`

  // Grants: read and written one change at a time.
  let queue: Promise<unknown> = Promise.resolve()
  const readGrants = async (): Promise<Grant[]> => {
    try {
      const parsed = grantsFileSchema.safeParse(JSON.parse(await readFile(config.grantsFile, 'utf8')))
      return parsed.success ? parsed.data.grants : []
    } catch {
      return []
    }
  }
  const changeGrants = <T>(change: (grants: Grant[]) => T): Promise<T> => {
    const run = queue.then(async () => {
      const grants = (await readGrants()).filter((g) => g.expires > now())
      const result = change(grants)
      const tmp = `${config.grantsFile}.tmp`
      await writeFile(tmp, `${JSON.stringify({ grants }, null, 2)}\n`, { mode: 0o600 })
      await rename(tmp, config.grantsFile)
      return result
    })
    queue = run.catch(() => undefined)
    return run
  }

  const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
    res.end(JSON.stringify(body))
  }
  const html = (res: ServerResponse, status: number, body: string) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(body)
  }
  const readForm = async (req: IncomingMessage) => {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 16_384) throw new Error('body too large')
    }
    return body
  }

  /** The tokens of a grant whose refresh token has just been set. */
  const tokens = (grant: Grant, account: { name: string; password: string }) => {
    const refresh = seal(config.secret, 'refresh', { g: grant.id, n: randomBytes(16).toString('base64url') })
    grant.token = sha256(refresh)
    grant.expires = now() + REFRESH_TTL_MS
    const access = seal(config.secret, 'access', { u: account.name, f: fingerprint(account.password), e: now() + ACCESS_TTL_MS, a: grant.resource })
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_MS / 1000, refresh_token: refresh }
  }

  /** The authorization request, checked; `client` null when nothing may be sent back to the caller. */
  function authorizeRequest(req: IncomingMessage, params: URLSearchParams) {
    const client = clientSchema.safeParse(unseal(config.secret, 'client', params.get('client_id') ?? ''))
    if (!client.success) return { client: null }
    const redirect = params.get('redirect_uri') ?? (client.data.r.length === 1 ? client.data.r[0]! : '')
    if (!client.data.r.includes(redirect)) return { client: null }
    const resource = params.get('resource')
    let error: string | undefined
    if (params.get('response_type') !== 'code') error = 'unsupported_response_type'
    else if (params.get('code_challenge_method') !== 'S256' || !/^[\w.~-]{43,128}$/.test(params.get('code_challenge') ?? '')) error = 'invalid_request'
    else if (resource && resource.replace(/\/$/, '') !== resourceOf(req)) error = 'invalid_target'
    return { client: client.data, redirect, error }
  }

  const sendBack = (req: IncomingMessage, res: ServerResponse, redirect: string, params: Record<string, string>, state: string | null) => {
    const url = new URL(redirect)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
    if (state !== null) url.searchParams.set('state', state)
    url.searchParams.set('iss', origin(req))
    res.writeHead(302, { Location: url.href, 'Cache-Control': 'no-store' })
    res.end()
  }

  /** Serves the OAuth routes; false when the request is not one of them. */
  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname
    const base = origin(req)

    if (req.method === 'GET' && (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp')) {
      json(res, 200, { resource: resourceOf(req), authorization_servers: [base], bearer_methods_supported: ['header'] })
      return true
    }
    if (req.method === 'GET' && path === '/.well-known/oauth-authorization-server') {
      json(res, 200, {
        issuer: base,
        authorization_endpoint: `${base}/oauth/authorize`,
        token_endpoint: `${base}/oauth/token`,
        registration_endpoint: `${base}/oauth/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        authorization_response_iss_parameter_supported: true,
      })
      return true
    }

    if (req.method === 'POST' && path === '/oauth/register') {
      let body: unknown
      try {
        body = JSON.parse(await readForm(req))
      } catch {
        body = null
      }
      const reg = registrationSchema.safeParse(body)
      if (!reg.success) {
        json(res, 400, { error: reg.error.issues.some((i) => i.path[0] === 'redirect_uris') ? 'invalid_redirect_uri' : 'invalid_client_metadata' })
        return true
      }
      const name = reg.data.client_name || new URL(reg.data.redirect_uris[0]!).host
      json(res, 201, {
        client_id: seal(config.secret, 'client', { r: reg.data.redirect_uris, n: name }),
        client_id_issued_at: Math.floor(now() / 1000),
        client_name: name,
        redirect_uris: reg.data.redirect_uris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      })
      return true
    }

    if (path === '/oauth/authorize' && (req.method === 'GET' || req.method === 'POST')) {
      const lang = langOf(req)
      const t = text(lang)
      if (req.method === 'POST' && config.foreign(req)) {
        html(res, 403, '')
        return true
      }
      const params = req.method === 'POST' ? new URLSearchParams(await readForm(req)) : url.searchParams
      const request = authorizeRequest(req, params)
      // An unknown client or an undeclared return: say so here, send nothing anywhere.
      if (!request.client) {
        html(res, 400, loginPage(lang, { action: '/oauth/authorize', hidden: {}, error: t.badClient, closed: true }))
        return true
      }
      if (request.error) {
        sendBack(req, res, request.redirect, { error: request.error }, params.get('state'))
        return true
      }
      const keep = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'resource']
      const hidden = Object.fromEntries(keep.flatMap((k) => (params.has(k) ? [[k, params.get(k)!]] : [])))
      const form = {
        action: '/oauth/authorize',
        hidden,
        notice: t.grant.replace('{client}', request.client.n).replace('{host}', new URL(request.redirect).host),
      }
      if (req.method === 'GET') {
        html(res, 200, loginPage(lang, form))
        return true
      }
      const client = config.clientOf(req)
      const locked = config.guard.lockedUntil(client)
      if (locked) {
        html(res, 429, loginPage(lang, { ...form, error: t.locked.replace('{n}', String(Math.ceil((locked - now()) / 60_000))) }))
        return true
      }
      const account = await checkLogin(await readUsers(config.usersFile), params.get('name') ?? '', params.get('password') ?? '')
      if (!account) {
        config.guard.fail(client)
        html(res, 401, loginPage(lang, { ...form, error: t.wrong }))
        return true
      }
      config.guard.succeed(client)
      for (const [k, c] of codes) if (c.expires <= now()) codes.delete(k)
      const code = randomBytes(32).toString('base64url')
      codes.set(code, {
        client: params.get('client_id')!, redirect: request.redirect, challenge: params.get('code_challenge')!,
        user: account.name, resource: resourceOf(req), expires: now() + CODE_TTL_MS,
      })
      sendBack(req, res, request.redirect, { code }, params.get('state'))
      return true
    }

    if (req.method === 'POST' && path === '/oauth/token') {
      const params = new URLSearchParams(await readForm(req))
      const fail = (error: string) => json(res, 400, { error })
      const grantType = params.get('grant_type')
      const clientId = params.get('client_id') ?? ''
      const users = await readUsers(config.usersFile)

      if (grantType === 'authorization_code') {
        const code = codes.get(params.get('code') ?? '')
        codes.delete(params.get('code') ?? '')
        const verifier = params.get('code_verifier') ?? ''
        if (!code || code.expires <= now() || code.client !== clientId || code.redirect !== params.get('redirect_uri')
          || sha256(verifier) !== code.challenge) {
          fail('invalid_grant')
          return true
        }
        const account = users.users.find((u) => u.name === code.user)
        if (!account) {
          fail('invalid_grant')
          return true
        }
        const body = await changeGrants((grants) => {
          const grant: Grant = { id: randomBytes(16).toString('base64url'), user: account.name, client: sha256(clientId),
            print: fingerprint(account.password), resource: code.resource, token: '', expires: 0 }
          grants.push(grant)
          return tokens(grant, account)
        })
        json(res, 200, body)
        return true
      }

      if (grantType === 'refresh_token') {
        const presented = params.get('refresh_token') ?? ''
        const sealed = refreshSchema.safeParse(unseal(config.secret, 'refresh', presented))
        if (!sealed.success) {
          fail('invalid_grant')
          return true
        }
        const body = await changeGrants((grants) => {
          const i = grants.findIndex((g) => g.id === sealed.data.g)
          const grant = grants[i]
          if (!grant) return null
          const account = users.users.find((u) => u.name === grant.user)
          // A token already used (stolen, or replayed): the whole grant goes.
          if (grant.token !== sha256(presented) || !account || fingerprint(account.password) !== grant.print) {
            grants.splice(i, 1)
            return null
          }
          if (grant.client !== sha256(clientId)) return null
          return tokens(grant, account)
        })
        if (body) json(res, 200, body)
        else fail('invalid_grant')
        return true
      }

      fail('unsupported_grant_type')
      return true
    }
    return false
  }

  /** The account of the request's access token: null when there is none, 'invalid' when it does not hold. */
  async function bearer(req: IncomingMessage): Promise<string | null | 'invalid'> {
    const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1]
    if (!token) return null
    const access = accessSchema.safeParse(unseal(config.secret, 'access', token))
    if (!access.success || access.data.e <= now() || access.data.a !== resourceOf(req)) return 'invalid'
    const account = (await readUsers(config.usersFile)).users.find((u) => u.name === access.data.u)
    return account && fingerprint(account.password) === access.data.f ? account.name : 'invalid'
  }

  /** 401 that tells the client where to sign in. */
  function challenge(req: IncomingMessage, res: ServerResponse, invalid: boolean) {
    const metadata = `${origin(req)}/.well-known/oauth-protected-resource/mcp`
    res.writeHead(401, {
      'WWW-Authenticate': `Bearer resource_metadata="${metadata}"${invalid ? ', error="invalid_token"' : ''}`,
      'Cache-Control': 'no-store',
    })
    res.end()
  }

  return { handle, bearer, challenge }
}

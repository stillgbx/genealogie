import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { TLSSocket } from 'node:tls'
import { extname, join, normalize, posix, sep } from 'node:path'
import { checkLogin, LoginGuard, readUsers, SESSION_DAYS, sessionToken, sessionUser } from './auth.ts'
import { prefsSchema, readPrefs, writePrefs } from './prefs.ts'
import type { System } from './system.ts'

// The home server: the built app (`dist/`) and the real tree (`data/tree.json`, `data/media/`),
// both behind a sign-in. Nothing else of `data/` is ever served (backups, the accounts file).

export interface ServerConfig {
  distDir: string
  dataDir: string
  usersFile: string
  /** Signs the session cookies. */
  secret: string
  /** Behind a reverse proxy: take the client address and the scheme from its X-Forwarded-* headers. */
  trustProxy: boolean
  /** The running version and the update (/api/system/*); without it, those routes do not exist. */
  system?: System
}

const COOKIE = 'genealogie_session'
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf', '.webmanifest': 'application/manifest+json; charset=utf-8',
}

const TEXT = {
  fr: { title: 'Connexion', name: 'Nom', password: 'Mot de passe', submit: 'Se connecter', wrong: 'Nom ou mot de passe incorrect.', locked: 'Trop d’essais : réessayez dans {n} min.' },
  en: { title: 'Sign in', name: 'Name', password: 'Password', submit: 'Sign in', wrong: 'Wrong name or password.', locked: 'Too many attempts: try again in {n} min.' },
}
type Lang = keyof typeof TEXT
const langOf = (req: IncomingMessage): Lang => (/^\s*fr\b/i.test(req.headers['accept-language'] ?? 'fr') ? 'fr' : 'en')

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function loginPage(lang: Lang, next: string, error?: string): string {
  const t = TEXT[lang]
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${t.title}</title>
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<style>
  body { display: grid; min-height: 100vh; margin: 0; place-items: center; font: 15px/1.45 system-ui, 'Segoe UI', Roboto, sans-serif;
    color: light-dark(#2e2a23, #ece4d2); background: light-dark(#f4efe4, #1d1a16); }
  form { display: grid; gap: 14px; width: min(320px, 90vw); padding: 28px; border: 1px solid light-dark(#d3c8b0, #4a4336);
    border-radius: 12px; background: light-dark(#fffaf0, #28241e); box-shadow: 0 6px 20px rgb(0 0 0 / 15%); }
  h1 { margin: 0 0 4px; font: 600 24px Georgia, 'Times New Roman', serif; }
  label { display: grid; gap: 4px; color: light-dark(#6f6757, #a69b86); font-size: 13px; }
  input { padding: 8px 10px; border: 1px solid light-dark(#d3c8b0, #4a4336); border-radius: 8px; font: inherit;
    color: inherit; background: light-dark(#fff, #1d1a16); }
  button { padding: 9px; border: 0; border-radius: 8px; font: inherit; font-weight: 600; cursor: pointer;
    color: light-dark(#fffaf0, #1d1a16); background: light-dark(#8a4b1f, #e0a26d); }
  :focus-visible { outline: 2px solid light-dark(#8a4b1f, #e0a26d); outline-offset: 2px; }
  .error { margin: 0; color: light-dark(#a8323c, #f08f97); }
</style>
</head>
<body>
<form method="post" action="/login">
  <h1>${t.title}</h1>
  ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
  <input type="hidden" name="next" value="${esc(next)}">
  <label>${t.name}<input name="name" autocomplete="username" required autofocus></label>
  <label>${t.password}<input name="password" type="password" autocomplete="current-password" required></label>
  <button>${t.submit}</button>
</form>
</body>
</html>`
}

/** A path of this site to go back to after signing in; anything else is the home page. */
const safeNext = (next: string | null | undefined) => (next && /^\/(?![/\\])/.test(next) ? next : '/')

function cookies(req: IncomingMessage): Map<string, string> {
  return new Map((req.headers.cookie ?? '').split(';').flatMap((part) => {
    const i = part.indexOf('=')
    return i > 0 ? [[part.slice(0, i).trim(), part.slice(i + 1).trim()] as [string, string]] : []
  }))
}

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > limit) throw new Error('body too large')
  }
  return body
}
const readForm = async (req: IncomingMessage) => new URLSearchParams(await readBody(req, 8192))

async function sendFile(res: ServerResponse, file: string, cache: string): Promise<boolean> {
  const info = await stat(file).catch(() => null)
  const type = MIME[extname(file).toLowerCase()]
  if (!info?.isFile() || !type) return false
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': cache })
  createReadStream(file).pipe(res)
  return true
}

/** `rel` resolved inside `dir`, or null if it would leave it. */
function inside(dir: string, rel: string): string | null {
  const file = join(dir, normalize(rel))
  return file.startsWith(dir + sep) ? file : null
}

export function createHandler(config: ServerConfig) {
  const guard = new LoginGuard()
  const clientOf = (req: IncomingMessage) => (config.trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim())
    || req.socket.remoteAddress || '?'
  const isHttps = (req: IncomingMessage) => (config.trustProxy
    ? String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim() === 'https'
    : !!(req.socket as TLSSocket).encrypted)
  const setCookie = (req: IncomingMessage, value: string, maxAge: number) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`
  const redirect = (res: ServerResponse, to: string, headers: Record<string, string> = {}) => {
    res.writeHead(303, { Location: to, ...headers })
    res.end()
  }
  const html = (res: ServerResponse, status: number, body: string) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(body)
  }
  /** A form posted from another site (the same-site rule of the cookie does not cover a sign-in). */
  const foreign = (req: IncomingMessage) => {
    const origin = req.headers.origin
    if (!origin || origin === 'null') return false
    try {
      return new URL(origin).host !== req.headers.host
    } catch {
      return true
    }
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'same-origin')
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname
    const lang = langOf(req)

    if (path === '/login' && req.method === 'GET') return html(res, 200, loginPage(lang, safeNext(url.searchParams.get('next'))))
    if (path === '/login' && req.method === 'POST') {
      if (foreign(req)) return html(res, 403, '')
      const form = await readForm(req)
      const next = safeNext(form.get('next'))
      const client = clientOf(req)
      const locked = guard.lockedUntil(client)
      if (locked) {
        const minutes = String(Math.ceil((locked - Date.now()) / 60_000))
        return html(res, 429, loginPage(lang, next, TEXT[lang].locked.replace('{n}', minutes)))
      }
      const user = await checkLogin(await readUsers(config.usersFile), form.get('name') ?? '', form.get('password') ?? '')
      if (!user) {
        guard.fail(client)
        return html(res, 401, loginPage(lang, next, TEXT[lang].wrong))
      }
      guard.succeed(client)
      return redirect(res, next, { 'Set-Cookie': setCookie(req, sessionToken(config.secret, user), SESSION_DAYS * 86_400) })
    }
    if (path === '/logout' && req.method === 'POST') {
      if (foreign(req)) return html(res, 403, '')
      return redirect(res, '/login', { 'Set-Cookie': setCookie(req, '', 0) })
    }

    // The browser fetches the manifest without the session cookie, to install the app: it and the
    // icons are served to anyone. They hold nothing of the tree.
    if (req.method === 'GET' || req.method === 'HEAD') {
      const file = path === '/manifest.webmanifest' || /^\/icons\/[\w.-]+$/.test(path) ? join(config.distDir, path) : null
      if (file && await sendFile(res, file, 'no-cache')) return
    }

    const token = cookies(req).get(COOKIE)
    const user = token ? sessionUser(config.secret, token, await readUsers(config.usersFile)) : null
    if (!user) {
      if (req.method === 'GET' && (req.headers.accept ?? '').includes('text/html')) {
        return redirect(res, `/login?next=${encodeURIComponent(path + url.search)}`)
      }
      res.writeHead(401, { 'Cache-Control': 'no-store' })
      return void res.end()
    }
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    // Any signed-in account may see the version and start an update.
    if (config.system && path === '/api/system/update' && req.method === 'POST') {
      if (foreign(req)) return json(403, { error: 'foreign' })
      const r = await config.system.update()
      return 'status' in r ? json(202, r) : json(409, { error: r.refused })
    }
    // The pruned links of the account (data/prefs/), read and replaced whole.
    if (path === '/api/prefs' && req.method === 'PUT') {
      if (foreign(req)) return json(403, { error: 'foreign' })
      let body: unknown
      try {
        body = JSON.parse(await readBody(req, 256 * 1024))
      } catch {
        return json(400, { error: 'invalid' })
      }
      const prefs = prefsSchema.safeParse(body)
      if (!prefs.success) return json(400, { error: 'invalid' })
      await writePrefs(join(config.dataDir, 'prefs'), user, prefs.data)
      return json(200, prefs.data)
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405)
      return void res.end()
    }
    if (config.system && path === '/api/system/version') return json(200, await config.system.version(url.searchParams.get('refresh') === '1'))
    if (config.system && path === '/api/system/update') return json(200, { status: await config.system.status() })

    if (path === '/auth/me') return json(200, { name: user })
    if (path === '/api/prefs') return json(200, await readPrefs(join(config.dataDir, 'prefs'), user))

    // Decoded, then normalised BEFORE routing: `/data/media/..%2Fusers.json` must not reach data/.
    let rel = ''
    try {
      rel = decodeURIComponent(path)
    } catch {
      // A malformed escape: nothing matches.
    }
    rel = /[\\\0]/.test(rel) ? '' : posix.normalize(rel)
    if (rel === '/data/tree.json') {
      if (await sendFile(res, join(config.dataDir, 'tree.json'), 'no-store')) return
    } else if (rel.startsWith('/data/media/')) {
      const file = inside(join(config.dataDir, 'media'), rel.slice('/data/media/'.length))
      if (file && await sendFile(res, file, 'no-store')) return
    } else if (rel.startsWith('/') && !rel.startsWith('/data/')) {
      const file = inside(config.distDir, rel)
      // Vite's hashed bundles never change; everything else is checked again at each visit.
      if (file && await sendFile(res, file, rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')) return
      // A route of the app (/person/…): its page.
      if (!extname(rel) && await sendFile(res, join(config.distDir, 'index.html'), 'no-cache')) return
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not found')
  }
}

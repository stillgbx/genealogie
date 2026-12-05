import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHandler } from './app.ts'

// Starts the home server:   npm run build && npm start
//
//   PORT=8080            listening port
//   HOST=0.0.0.0         listening address (127.0.0.1 behind a reverse proxy on the same machine)
//   TRUST_PROXY=1        behind a reverse proxy (HTTPS): trust its X-Forwarded-For / -Proto
//   USERS_FILE           accounts file, default data/users.json (npm run user)
//   SESSION_SECRET       signs the sessions; default: generated once into data/.session-secret

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const dataDir = resolve(root, 'data')
const distDir = resolve(root, 'dist')

function secret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  const file = join(dataDir, '.session-secret')
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('base64url'), { mode: 0o600 })
  return readFileSync(file, 'utf8').trim()
}

if (!existsSync(join(distDir, 'index.html'))) {
  console.error('[server] dist/ is missing: run npm run build first')
  process.exit(1)
}
const usersFile = resolve(process.env.USERS_FILE ?? join(dataDir, 'users.json'))
if (!existsSync(usersFile)) console.warn(`[server] no accounts file (${usersFile}): create one with npm run user -- add <name>`)

const handle = createHandler({ distDir, dataDir, usersFile, secret: secret(), trustProxy: process.env.TRUST_PROXY === '1' })
const port = Number(process.env.PORT ?? 8080)
const host = process.env.HOST ?? '0.0.0.0'

createServer((req, res) => {
  handle(req, res).catch((e: unknown) => {
    console.error('[server]', req.method, req.url?.split('?')[0], e instanceof Error ? e.message : e)
    if (!res.headersSent) res.writeHead(500)
    res.end()
  })
}).listen(port, host, () => console.log(`[server] http://${host}:${port}`))

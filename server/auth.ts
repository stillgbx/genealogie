import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { z } from 'zod'

// Accounts and sessions of the home server (server/index.ts).
//
// - Accounts: one JSON file (`data/users.json` by default, never versioned), passwords hashed with
//   scrypt, written by `npm run user`. Re-read at each sign-in and each request: removing an account
//   or changing its password takes effect at once.
// - Sessions: a signed cookie, nothing stored on the server. It names the account, its expiry and a
//   fingerprint of the password hash, so that a new password closes the sessions opened with the
//   old one.

const SCRYPT = { N: 16384, r: 8, p: 1 }
const derive = (password: string, salt: Buffer) => new Promise<Buffer>((ok, ko) =>
  scrypt(password, salt, 32, SCRYPT, (err, key) => (err ? ko(err) : ok(key))))

/** `scrypt$<base64url salt>$<base64url key>`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64url')}$${(await derive(password, salt)).toString('base64url')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, salt, key] = stored.split('$')
  if (algo !== 'scrypt' || !salt || !key) return false
  const expected = Buffer.from(key, 'base64url')
  const got = await derive(password, Buffer.from(salt, 'base64url'))
  return got.length === expected.length && timingSafeEqual(got, expected)
}

/** Spent on an unknown name, so that the answer takes as long as for a known one. */
const DUMMY_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'

// --- users file -------------------------------------------------------------------------------

export const userNameSchema = z.string().trim().regex(/^[\p{L}\p{N}._@-]{1,64}$/u)
export const passwordSchema = z.string().min(8).max(256)
const usersFileSchema = z.object({
  users: z.array(z.object({ name: userNameSchema, password: z.string() })).default([]),
})
export type UsersFile = z.infer<typeof usersFileSchema>

/** No file is no account: nobody can sign in. */
export async function readUsers(path: string): Promise<UsersFile> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { users: [] }
    throw e
  }
  return usersFileSchema.parse(JSON.parse(text))
}

async function writeUsers(path: string, file: UsersFile) {
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 })
  await rename(tmp, path)
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Adds the account, or replaces its password. */
export async function saveUser(path: string, name: string, password: string): Promise<void> {
  const file = await readUsers(path)
  const hash = await hashPassword(password)
  const user = file.users.find((u) => sameName(u.name, name))
  if (user) user.password = hash
  else file.users.push({ name, password: hash })
  await writeUsers(path, file)
}

export async function deleteUser(path: string, name: string): Promise<boolean> {
  const file = await readUsers(path)
  const users = file.users.filter((u) => !sameName(u.name, name))
  if (users.length === file.users.length) return false
  await writeUsers(path, { users })
  return true
}

// --- sessions ---------------------------------------------------------------------------------

export const SESSION_DAYS = 30

/** Changes with the password: a token that carries it dies with the old password. */
export const fingerprint = (hash: string) => createHash('sha256').update(hash).digest('base64url').slice(0, 16)
const sign = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('base64url')

/** `<name>.<expiry ms>.<fingerprint>.<signature>`, the name base64url-encoded. */
export function sessionToken(secret: string, user: { name: string; password: string }, now = Date.now()): string {
  const payload = [Buffer.from(user.name).toString('base64url'), now + SESSION_DAYS * 86_400_000, fingerprint(user.password)].join('.')
  return `${payload}.${sign(secret, payload)}`
}

/** The account a token stands for, if it is genuine, unexpired, and the account unchanged. */
export function sessionUser(secret: string, token: string, users: UsersFile, now = Date.now()): string | null {
  const parts = token.split('.')
  if (parts.length !== 4) return null
  const [name64, expiry, print, signature] = parts as [string, string, string, string]
  const expected = Buffer.from(sign(secret, `${name64}.${expiry}.${print}`))
  const got = Buffer.from(signature)
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null
  if (!(Number(expiry) > now)) return null
  const name = Buffer.from(name64, 'base64url').toString()
  const user = users.users.find((u) => u.name === name)
  return user && fingerprint(user.password) === print ? user.name : null
}

/** Checks a name and password; the account's exact name when they match. */
export async function checkLogin(users: UsersFile, name: string, password: string): Promise<{ name: string; password: string } | null> {
  const user = users.users.find((u) => sameName(u.name, name.trim()))
  const ok = await verifyPassword(password, user?.password ?? DUMMY_HASH)
  return ok && user ? user : null
}

// --- brute force ------------------------------------------------------------------------------

/** After `max` failures from one address within `windowMs`, that address waits `windowMs`. */
export class LoginGuard {
  private readonly failures = new Map<string, number[]>()
  private readonly max: number
  private readonly windowMs: number
  private readonly now: () => number

  constructor(max = 5, windowMs = 15 * 60_000, now = () => Date.now()) {
    this.max = max
    this.windowMs = windowMs
    this.now = now
  }

  /** When the address may try again, or null if it may now. */
  lockedUntil(client: string): number | null {
    const t = this.now()
    const recent = (this.failures.get(client) ?? []).filter((at) => at > t - this.windowMs)
    this.failures.set(client, recent)
    return recent.length >= this.max ? recent[recent.length - this.max]! + this.windowMs : null
  }

  fail(client: string) { this.failures.set(client, [...(this.failures.get(client) ?? []), this.now()]) }

  succeed(client: string) { this.failures.delete(client) }
}

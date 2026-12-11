import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

// The choices of each account that follow it from one device to another: the links it pruned, its
// reference person (the root of the tree as it sees it), its display switches and its settings.
// One file per account, in data/prefs/ (they name persons of the real tree: private, never served).

const id = z.string().min(1).max(200)
export const prefsSchema = z.object({
  cuts: z.array(z.object({ person: id, union: id })).max(2000).default([]),
  /** The person the tree is seen from, in place of the file's root (usually the account's owner). */
  root: id.optional(),
  /** The switches of the toolbar, as last left (src/stores/view.ts). */
  view: z.object({
    lineage: z.boolean(),
    collaterals: z.number().int().min(0).max(5),
    sides: z.boolean(),
    unverified: z.boolean(),
  }).partial().optional(),
  /** The settings (src/stores/settings.ts), kept as the app stores them; it checks them on reading. */
  display: z.object({
    locale: z.string().max(40),
    appearance: z.string().max(40),
    theme: z.string().max(40),
    layoutOrder: z.string().max(40),
    layoutDirection: z.string().max(40),
  }).partial().optional(),
})
export type Prefs = z.infer<typeof prefsSchema>

/** The file of an account: its name kept readable, nothing in it that could leave the folder. */
export const prefsFile = (dir: string, user: string) =>
  join(dir, `${encodeURIComponent(user.toLowerCase()).replace(/\./g, '%2E')}.json`)

export async function readPrefs(dir: string, user: string): Promise<Prefs> {
  try {
    const parsed = prefsSchema.safeParse(JSON.parse(await readFile(prefsFile(dir, user), 'utf8')))
    if (parsed.success) return parsed.data
  } catch {
    // No file yet, or one that does not parse: no choice made.
  }
  return { cuts: [] }
}

export async function writePrefs(dir: string, user: string, prefs: Prefs): Promise<void> {
  await mkdir(dir, { recursive: true })
  const file = prefsFile(dir, user)
  // Written aside then moved: a reader never sees half a file.
  await writeFile(`${file}.tmp`, JSON.stringify(prefs, null, 2) + '\n')
  await rename(`${file}.tmp`, file)
}

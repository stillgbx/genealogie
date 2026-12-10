import { z } from 'zod'

// The tree file format (`data/tree.json`, `public/demo/tree.json`).
//
// Persons and unions are separate records: a person may belong to several unions, and a child is
// attached to a union (or to a single-parent "union"), which is what makes blended families,
// half-siblings and adoptions expressible. Every fact carries the ids of the sources that back it.

/** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`: a date is only as precise as the record it comes from. */
const partialDate = z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, 'expected YYYY, YYYY-MM or YYYY-MM-DD')

export const DATE_QUALIFIERS = ['exact', 'about', 'before', 'after', 'between'] as const
export const dateSchema = z.object({
  value: partialDate,
  qualifier: z.enum(DATE_QUALIFIERS).default('exact'),
  /** Upper bound, for `between`. */
  to: partialDate.optional(),
})

export const placeSchema = z.object({
  /** Commune as written today. */
  name: z.string().min(1),
  /** French department number or foreign region. */
  region: z.string().optional(),
  country: z.string().optional(),
  /** INSEE commune code, when known: it survives renames and mergers. */
  insee: z.string().optional(),
  /** Where it is on the maps, in degrees (WGS 84); `npm run geocode` fills them from `insee`. */
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
}).refine((p) => (p.lat === undefined) === (p.lon === undefined), { message: 'lat and lon go together' })

/**
 * Shown as a badge on the card: `died-for-france` (the mention "Mort pour la France"), `decoration`
 * (a medal or an order, named in `detail`), `ward` (pupille de la Nation), `convict` (a sentence to
 * the bagne: its date, the court and the sentence in `detail`), `canonization` (a saint of the Church:
 * the date of the canonization, the pope in `detail`).
 */
export const PERSON_EVENT_TYPES = ['birth', 'baptism', 'death', 'burial', 'residence', 'occupation', 'military', 'died-for-france', 'decoration', 'ward', 'convict', 'canonization', 'naturalization', 'other'] as const
export const UNION_EVENT_TYPES = ['marriage', 'pacs', 'engagement', 'divorce', 'separation', 'other'] as const

const eventBase = {
  date: dateSchema.optional(),
  place: placeSchema.optional(),
  /** Free text: the occupation, the regiment, what "other" is. */
  detail: z.string().optional(),
  sources: z.array(z.string()).default([]),
}
export const personEventSchema = z.object({ type: z.enum(PERSON_EVENT_TYPES), ...eventBase })
export const unionEventSchema = z.object({ type: z.enum(UNION_EVENT_TYPES), ...eventBase })

/** A story, an anecdote, a remark: anything narrative attached to a person. */
export const noteSchema = z.object({
  title: z.string().optional(),
  text: z.string().min(1),
  sources: z.array(z.string()).default([]),
})

export const SEXES = ['M', 'F', 'X'] as const
export const personSchema = z.object({
  id: z.string().min(1),
  sex: z.enum(SEXES).optional(),
  /** All given names, in the order of the birth record. */
  given: z.array(z.string().min(1)).default([]),
  /** The given name actually used, when it is not the first. */
  usual: z.string().optional(),
  /** Birth surname. */
  surname: z.string().default(''),
  /** Marks the person for any future export; hides nothing here, the file is private. */
  living: z.boolean().default(false),
  /**
   * Kept off the tree, the maps and the search (a former partner without children, say): the person shows only
   * on the panel of their partners, under "Other unions", and on their own panel.
   */
  hidden: z.boolean().default(false),
  events: z.array(personEventSchema).default([]),
  notes: z.array(noteSchema).default([]),
  media: z.array(z.string()).default([]),
  /** The photo of the person shown at the head of their panel: a media id, kept apart from `media` (a grave, a record). */
  portrait: z.string().optional(),
})

export const UNION_TYPES = ['marriage', 'pacs', 'cohabitation', 'unknown'] as const
export const CHILD_RELATIONS = ['biological', 'adopted', 'foster', 'unknown'] as const
export const unionSchema = z.object({
  id: z.string().min(1),
  type: z.enum(UNION_TYPES).default('unknown'),
  /** One partner only: the other parent is unknown. */
  partners: z.array(z.string()).min(1).max(2),
  events: z.array(unionEventSchema).default([]),
  children: z.array(z.object({
    person: z.string(),
    relation: z.enum(CHILD_RELATIONS).default('biological'),
    /**
     * The records do not all agree on this link (a parent's name, an age): it is shown as one to
     * confirm, and the child's notes say why.
     */
    uncertain: z.boolean().default(false),
    sources: z.array(z.string()).default([]),
  })).default([]),
})

export const SOURCE_TYPES = ['civil-record', 'parish-record', 'census', 'military', 'death-index', 'notarial', 'press', 'grave', 'family', 'online-tree', 'other'] as const
/** `primary`: the record itself was read. `secondary`: an index or a transcription. `unverified`: hearsay, someone else's tree. */
export const CONFIDENCES = ['primary', 'secondary', 'unverified'] as const
export const sourceSchema = z.object({
  id: z.string().min(1),
  type: z.enum(SOURCE_TYPES),
  title: z.string().min(1),
  /** Who holds the document: departmental archives, town hall, family papers. */
  repository: z.string().optional(),
  /** Call number, register and page or view. */
  reference: z.string().optional(),
  url: z.url().optional(),
  /** When the source was consulted (`YYYY-MM-DD`). */
  accessed: partialDate.optional(),
  confidence: z.enum(CONFIDENCES).default('secondary'),
  transcription: z.string().optional(),
  note: z.string().optional(),
})

export const mediaSchema = z.object({
  id: z.string().min(1),
  /** Path relative to `data/media/`. */
  file: z.string().min(1),
  title: z.string().optional(),
  date: dateSchema.optional(),
})

export const treeSchema = z.object({
  version: z.literal(1),
  title: z.string().default(''),
  /** The person the view centres on when it opens. */
  root: z.string().optional(),
  persons: z.array(personSchema).default([]),
  unions: z.array(unionSchema).default([]),
  sources: z.array(sourceSchema).default([]),
  media: z.array(mediaSchema).default([]),
})

export type PartialDate = z.infer<typeof dateSchema>
export type Place = z.infer<typeof placeSchema>
export type PersonEvent = z.infer<typeof personEventSchema>
export type UnionEvent = z.infer<typeof unionEventSchema>
export type Person = z.infer<typeof personSchema>
export type Union = z.infer<typeof unionSchema>
export type Source = z.infer<typeof sourceSchema>
export type Media = z.infer<typeof mediaSchema>
export type Note = z.infer<typeof noteSchema>
export type Tree = z.infer<typeof treeSchema>

/**
 * Parses a tree and checks what the shape alone cannot say: unique ids, references that resolve,
 * nobody their own ancestor. Returns the tree, or the list of problems as `path: message`.
 */
export function parseTree(raw: unknown): { tree: Tree; issues: [] } | { tree: null; issues: string[] } {
  const parsed = treeSchema.safeParse(raw)
  if (!parsed.success) {
    return { tree: null, issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }
  }
  const tree = parsed.data
  const issues: string[] = []
  const ids = (kind: string, list: { id: string }[]) => {
    const seen = new Set<string>()
    for (const { id } of list) {
      if (seen.has(id)) issues.push(`${kind}.${id}: duplicate id`)
      seen.add(id)
    }
    return seen
  }
  const persons = ids('persons', tree.persons)
  const sources = ids('sources', tree.sources)
  const media = ids('media', tree.media)
  ids('unions', tree.unions)

  const needSources = (where: string, list: string[]) => {
    for (const s of list) if (!sources.has(s)) issues.push(`${where}: unknown source "${s}"`)
  }
  if (tree.root !== undefined && !persons.has(tree.root)) issues.push(`root: unknown person "${tree.root}"`)
  for (const p of tree.persons) {
    p.events.forEach((e, i) => needSources(`persons.${p.id}.events.${i}`, e.sources))
    p.notes.forEach((n, i) => needSources(`persons.${p.id}.notes.${i}`, n.sources))
    for (const m of p.media) if (!media.has(m)) issues.push(`persons.${p.id}: unknown media "${m}"`)
    if (p.portrait !== undefined && !media.has(p.portrait)) issues.push(`persons.${p.id}: unknown portrait "${p.portrait}"`)
  }
  const parents = new Map<string, string[]>()
  for (const u of tree.unions) {
    for (const p of u.partners) if (!persons.has(p)) issues.push(`unions.${u.id}: unknown partner "${p}"`)
    if (new Set(u.partners).size !== u.partners.length) issues.push(`unions.${u.id}: same partner twice`)
    u.events.forEach((e, i) => needSources(`unions.${u.id}.events.${i}`, e.sources))
    for (const c of u.children) {
      if (!persons.has(c.person)) issues.push(`unions.${u.id}: unknown child "${c.person}"`)
      if (u.partners.includes(c.person)) issues.push(`unions.${u.id}: "${c.person}" is both partner and child`)
      needSources(`unions.${u.id}.children.${c.person}`, c.sources)
      parents.set(c.person, [...(parents.get(c.person) ?? []), ...u.partners])
    }
  }
  // Ancestry must be acyclic, or the layout would never end.
  const state = new Map<string, 'open' | 'done'>()
  const visit = (id: string): boolean => {
    if (state.get(id) === 'done') return false
    if (state.get(id) === 'open') return true
    state.set(id, 'open')
    const cyclic = (parents.get(id) ?? []).some(visit)
    state.set(id, 'done')
    return cyclic
  }
  for (const id of persons) if (visit(id)) issues.push(`persons.${id}: is their own ancestor`)

  return issues.length ? { tree: null, issues } : { tree, issues: [] }
}

---
name: arbre
description: Create or edit the family tree file (data/tree.json) - start a new tree, add or correct a person, a union (marriage, PACS, cohabitation, remarriage), a child link (biological, adopted), an event, a source, a story or a photo. Use whenever the user gives family information to record ("ajoute mon grand-père", "crée l'arbre", "il s'est remarié avec", "voici l'acte de naissance de") or asks to record what a search found.
---

# Editing the family tree

The tree is one JSON file, `data/tree.json`. Its format is defined by `src/model/schema.ts` (read it once per session; `public/demo/tree.json` is a complete example). `data/` is not versioned, so there is no git history to fall back on: follow the steps in order.

## Steps

1. **Read the current state.** If `data/tree.json` does not exist, create it (see "New tree"). Otherwise search it for the people concerned before adding anyone: a person already present is updated, never duplicated.
2. **Back up before the first edit of the session**: copy `data/tree.json` to `data/backups/tree-<YYYYMMDD-HHMMSS>.json`.
3. **Settle ambiguity before writing.** Ask the user when two people could be the same person, when a link is unclear (whose child, which union), or when a new fact contradicts a recorded one. Do not ask for what can stay empty.
4. **Edit the file** with targeted edits, keeping its 2-space formatting and the existing order.
5. **Validate**: `npm run check:data`. Fix every problem it reports; never leave the file invalid.
6. **Report** what was added or changed, what is still unsourced, and what a next search could confirm.

## New tree

```json
{ "version": 1, "title": "", "persons": [], "unions": [], "sources": [], "media": [] }
```

Ask for the title, then add people starting from the user and going up. Once the person the view should open on exists (usually the user), set `root` to their id; an empty `root` does not validate.

## Records

**Ids** are lower case, ASCII and hyphenated. They show in the address of a person's page, so they stay true to the record: when a name or a birth year built into an id turns out to be wrong, rename the id in the same edit, everywhere it is referenced (unions, children, `root`), and let `npm run check:data` confirm that no reference is left dangling. Do not rename for any other reason (a newly found middle name, a year that is only approximate):

- person: `p-<given>-<surname>-<birth year>` (omit the year if unknown; add `-2` on collision)
- union: `u-<partner id tail>-<partner id tail>`, or `u-<partner id tail>-seul` for a single parent
- source: `s-<kind>-<what>-<year>`; media: `m-<what>`

**Person**: `given` holds all given names in record order, `usual` the one used if it is not the first, `surname` the BIRTH surname (never a married name). Set `sex` when known. Set `living: true` for anyone not known to be dead and born less than 100 years ago.

**Dates** are `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, exactly as precise as the evidence. Uncertainty uses `qualifier` (`about`, `before`, `after`, `between` with `to`), never a made-up day or month.

**Places** use the commune's current name, the department number in `region`, and `insee` when known.

**Unions** carry the children:

- two partners, or one when the other parent is unknown;
- `type`: `marriage`, `pacs`, `cohabitation`, or `unknown`;
- marriage, PACS, divorce and separation are union `events`;
- someone who remarried has one union per partner;
- a child is listed in the union of their parents. A child adopted by a step-parent ALSO appears in the union of the parent and step-parent, with `"relation": "adopted"`;
- a step-parent who did not adopt is not linked to the child: the relationship shows through the parent's unions.

**Notes** (stories, anecdotes) go in the person's `notes`. **Media** files go in `data/media/`, are declared in `media`, and are referenced from the person's `media` list.

## Sources

Every event, child link and note lists the ids of its sources. One record of `sources` per document, reused by every fact it supports.

| What the fact rests on | `type` | `confidence` |
| --- | --- | --- |
| A record that was actually read (image or certified copy) | `civil-record`, `parish-record`, `census`, `military`, `notarial` | `primary` |
| An index, a transcript, the national death file | `death-index` or the record's type | `secondary` |
| What the user or a relative says, undocumented | `family` | `unverified` |
| Someone else's online tree | `online-tree` | `unverified` |

- For anything consulted online, record `repository`, `reference` (call number, register, view number), `url` and `accessed` (today's date).
- What the user tells you without a document is sourced to a `family` source (one shared record such as `s-famille-memoire` is enough), not left unsourced and not upgraded.
- When a better source confirms a fact, add it to the fact's `sources`; keep the older one.
- When sources disagree, keep the value of the most reliable one, and say in that source's `note` what the other one states.
- Never invent a fact, a date, a place or a source to fill a gap. Unknown stays absent.

## Privacy

Real names, dates and places exist only in `data/` and in this conversation. Never copy them into a versioned file, a test, a commit message or a file name outside `data/`. Examples in this skill and in the repository use the invented family of the demo tree. See `AGENTS.md`, section 1.

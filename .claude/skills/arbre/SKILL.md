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
5. **Locate, then validate.** If the edit added or changed a place, run `npm run geocode`: it fills only the coordinates still missing (only INSEE codes leave the machine) and backs the file up first. Then `npm run check:data`. Fix every problem it reports; never leave the file invalid.
6. **Report** what was added or changed, what is still unsourced, the places left without coordinates, and what a next search could confirm.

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

**Person**: `given` holds all given names in record order, `usual` the one used if it is not the first, `surname` the BIRTH surname (never a married name). Set `sex` when known. Set `living: true` for anyone not known to be dead and born less than 100 years ago.  Set `hidden: true` on a partner who should stay off the tree, the maps and the search (a former partner without children, say): they then show only under "Other unions" on their partners' panel.

**Dates** are `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, exactly as precise as the evidence. Uncertainty uses `qualifier` (`about`, `before`, `after`, `between` with `to`), never a made-up day or month.

**Places** use the commune's current name, the department number in `region`, and `insee` when known. Their `lat` / `lon` come from step 5 for the places that have an `insee`. A place without an INSEE code (abroad, a front) gets `lat` / `lon` by hand, from a gazetteer, rounded to 4 decimals; leave them out rather than guess.

**Unions** carry the children:

- two partners, or one when the other parent is unknown;
- `type`: `marriage`, `pacs`, `cohabitation`, or `unknown`;
- marriage, PACS, divorce and separation are union `events`;
- someone who remarried has one union per partner;
- a child is listed in the union of their parents. A child adopted by a step-parent ALSO appears in the union of the parent and step-parent, with `"relation": "adopted"`;
- a step-parent who did not adopt is not linked to the child: the relationship shows through the parent's unions;
- a link the records do not all agree on (a parent's given name, an age that does not fit) but that the evidence still supports, with the user's agreement, gets `"uncertain": true`: the tree draws it dotted with a question mark and the panel tags it "à confirmer". Say why in a note of the child (the discrepancies, the record that would settle it), and remove the flag once a record settles it. A link that rests on a namesake alone is not recorded at all.

**Distinctions** are person events and show as a badge on the card: `died-for-france` for the mention « Mort pour la France » (margin of the death record, Mémoire des hommes; not a word in the death's `detail`), `decoration` for a medal or an order (its name in `detail`, the date of the award), `ward` for a pupille de la Nation (the date of the judgment, the court in `detail`), `convict` for a sentence to the bagne (the date of the sentence; the court, the sentence and the offence in `detail`; the convict file of the Archives nationales d'outre-mer as source), `canonization` for a saint of the Church (the date of the canonization, the pope in `detail`). All need a source like any event: the military register, the Base Léonore, the margin of the birth record.

**Notes** (stories, anecdotes) go in the person's `notes`. **Media** files go in `data/media/`, are declared in `media`, and are referenced from the person's `media` list. A photo of the person themself is also named in their `portrait` (a media id): only that photo heads their panel, so never set it to a grave, a record or a group photo.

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

## Where to search

| Need | Resource | Notes |
| --- | --- | --- |
| Deaths since 1970 | INSEE death file via matchID, `https://deces.matchid.io/deces/api/v1/search?firstName=…&lastName=…` (add `birthDate=DD/MM/YYYY` to narrow) | JSON with birth and death date, place, INSEE code, file year and certificate number. An index: `death-index`, `secondary`. |
| Civil and parish records, Nord | Archives départementales du Nord, form "Actes paroissiaux et d'état civil" (`/search/form/dc4e871d-0b62-41fb-9921-5ded573781b8`, commune + year) | Each view of a register has the address `…/ark:/33518/<register>/<uuid>`, and its full-resolution image is `/images/<uuid>.jpg`. To read a hand, draw a crop of that image on a canvas in the page and take a screenshot: the viewer's own zoom is too coarse. To jump to any view without the viewer, `/visualizer/api?arkName=<register>&start=N&end=M&group=0` (fetched from a page of the site) returns each view's uuid, keyed by view number minus one. To find a record, read the yearly table first (end of each year: names, date, folio), then go to the act. |
| Soldiers who died for France (1914-1918, 1939-1945…) | MemorialGenWeb, `https://www.memorialgenweb.org/memorial3/html/fr/complementter.php?id=<n>` (search by surname, given name) | Gives the Mémoire des hommes data: unit, birth, death, cause, date of transcription in the home commune. A relevé: `military`, `secondary`. The site asks for an anti-bot code: ask the user to type it, never solve it yourself. |
| Military files beyond the war dead | Service historique de la Défense, `https://www.servicehistorique.sga.defense.gouv.fr/` (search of its archives, online inventories, online requests) | Officers' and resistance fighters' individual files, unit records, and the Caen centre for war victims (pupilles de la nation, pensions). Most files are requested, not read online. |

Online delivery delays: births after 100 years, marriages after 75, deaths after 25. A register that mixes births with marriages or deaths waits the full 100 years, so a recent marriage or death is often still at the town hall (a full copy of a death record can be requested by anyone). A margin note on a birth record (marriage, adoption by the nation) often points to the next record to find. A "pupille de la nation" mention often means a parent died in a war: check the war dead.

## Privacy

Real names, dates and places exist only in `data/` and in this conversation. Never copy them into a versioned file, a test, a commit message or a file name outside `data/`. Examples in this skill and in the repository use the invented family of the demo tree. See `AGENTS.md`, section 1.

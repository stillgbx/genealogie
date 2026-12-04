# Généalogie

Un arbre généalogique interactif : des cases reliées, déplaçables et zoomables, avec pour chaque personne le détail de ce qu'on sait et **la source de chaque information**.

Le dépôt ne contient que la technique. Les données de la famille restent sur la machine, dans un dossier jamais versionné ; un arbre fictif sert de démonstration et de jeu de test.

## Fonctions

- Arbre en cases reliées, pan (glisser, flèches) et zoom (molette, pincement, `+` / `-`).
- Familles recomposées : unions multiples, demi-frères et sœurs, parent seul, adoption.
- Fiche par personne : événements, parents, unions, enfants, fratrie, récits, photos, sources numérotées avec dépôt, cote, lien et niveau de confiance.
- Recherche par nom, insensible aux accents.
- Langue (français, anglais), apparence (système, clair, sombre) et thème au choix.

## Démarrer

Node 22 ou plus.

```sh
npm install
npm run dev
```

Sans fichier `data/tree.json`, l'application affiche l'arbre fictif de `public/demo/tree.json`.

| Commande | Rôle |
| --- | --- |
| `npm run dev` | serveur de développement |
| `npm run build` | build statique dans `dist/` (sans les données réelles) |
| `npm test` | tests (Vitest) |
| `npm run typecheck` | vérification des types |
| `npm run lint` | ESLint |
| `npm run check:data` | valide `data/tree.json` et l'arbre de démonstration |
| `npm run check:private` | cherche des données personnelles dans les fichiers versionnés |

## Les données

L'arbre réel est un fichier JSON unique, `data/tree.json`, accompagné de `data/media/` pour les photos et documents. Son format est décrit et validé par [src/model/schema.ts](src/model/schema.ts) ; [public/demo/tree.json](public/demo/tree.json) en est un exemple complet.

| Bloc | Contenu |
| --- | --- |
| `persons` | identité, événements (naissance, décès, profession…), récits, médias |
| `unions` | un ou deux partenaires, type (mariage, PACS, union libre), événements, enfants avec la nature du lien |
| `sources` | type, titre, dépôt, cote, URL, date de consultation, niveau de confiance, transcription |
| `media` | fichiers de `data/media/` |

Les dates s'écrivent `AAAA`, `AAAA-MM` ou `AAAA-MM-JJ`, avec un qualificatif possible (vers, avant, après, entre). Chaque événement, chaque lien de filiation et chaque récit cite les identifiants des sources qui l'appuient.

Une union porte ses enfants. Une personne remariée a donc deux unions, un enfant de parent seul une union à un seul partenaire, et un enfant adopté par un beau-parent apparaît dans les deux unions, avec le lien `adopted` dans la seconde.

### Remplir l'arbre avec Claude Code

Le skill `arbre` ([.claude/skills/arbre/SKILL.md](.claude/skills/arbre/SKILL.md)) décrit la procédure d'édition : sauvegarde dans `data/backups/`, identifiants, sources obligatoires, validation. Il se déclenche quand on donne des informations à enregistrer, ou à la demande avec `/arbre`.

## Confidentialité

- `data/` est ignoré par git, à l'exception de son README.
- Le serveur de développement sert `data/` sous `/data/` ; le build ne le copie jamais dans `dist/`.
- Un hook de pre-commit ([scripts/check-private.mjs](scripts/check-private.mjs)) refuse tout fichier de `data/`, tout nom de famille présent dans `data/tree.json`, et toute valeur listée dans `.private-denylist` (fichier local, ignoré par git). Un second hook vérifie le message de commit.
- Les hooks s'activent avec `npm run hooks`, une fois par clone.
- Les exemples, tests et documents n'utilisent que des noms inventés.

## Organisation

```
src/model/        format de l'arbre (schéma zod) et sa validation
src/lib/          placement de l'arbre (ELK), relations, formats, recherche
src/components/   canevas, fiche d'une personne, en-tête
src/composables/  pan et zoom
src/stores/       arbre chargé, réglages (Pinia)
src/i18n/         langues
src/themes/       thèmes (variables CSS dans src/styles/app.css)
scripts/          validation des données, garde-fou anti-fuite
public/demo/      arbre fictif
data/             données réelles, non versionnées
```

# Généalogie

Un arbre généalogique interactif : des cases reliées, déplaçables et zoomables, avec pour chaque personne le détail de ce qu'on sait et **la source de chaque information**.

Le dépôt ne contient que la technique. Les données de la famille restent sur la machine, dans un dossier jamais versionné ; un arbre fictif sert de démonstration et de jeu de test.

## Fonctions

- Arbre en cases reliées, pan (glisser, flèches) et zoom (molette, pincement, `+` / `-`).
- Disposition au choix dans les réglages (⚙) : « Par familles » (par défaut, chaque rangée dans l'ordre des familles) ou « Compacte » (moins de croisements), verticale ou horizontale. L'union actuelle d'une personne est placée à côté d'elle.
- En-tête : titre de l'arbre, nombre de personnes et de générations, période couverte ; « vues / total » quand l'élagage ou la lignée en masquent une partie.
- Familles recomposées : unions multiples, demi-frères et sœurs, parent seul, adoption.
- Fiche par personne : place par rapport à la personne de référence (« Grand-mère · côté paternel · Sosa 5 »), événements, parents, unions, enfants, fratrie, récits, photos, sources numérotées avec dépôt, cote, lien et niveau de confiance.
- Recherche par nom, insensible aux accents.
- Outils de vue : recentrer sur la personne sélectionnée (⌖), n'afficher que sa lignée, ascendants et descendants, élargie au choix à ses collatéraux (frères et sœurs, oncles et cousins… jusqu'à toute la parenté), colorer ses côtés paternel et maternel, cases et liens vers les parents (◐, réglage mémorisé).
- Élaguer : avec l'outil « Élaguer », un œil au milieu de chaque lien masque ce qui se trouve derrière (par exemple la famille d'un ex-conjoint). Un lien masqué laisse des pointillés et un œil barré qui le réaffichent. Les choix suivent le compte sur le serveur maison (`data/prefs/`), restent dans le navigateur sinon ; la carte et la recherche en tiennent compte.
- Non vérifiés : un interrupteur masque les personnes connues seulement par des sources non vérifiées (arbres en ligne ; la mémoire familiale ne compte pas), et ce qui n'est rattaché que par elles. Affichées, leurs cartes ont un contour en pointillés.
- Grands arbres : le placement est calculé en arrière-plan (web worker) et gardé par le navigateur (IndexedDB, sans aucun identifiant de l'arbre, vidé à la déconnexion) ; seules les cartes à l'écran sont dans la page.
- Lieux sur une carte, dessinée en local aux couleurs du thème (frontières Natural Earth, aucun service extérieur à la consultation) : mini-carte des lieux de la personne dans sa fiche (° naissance, ⚭ union, † décès, un seul point pour un même lieu), et vue « Carte » de tous les lieux de l'arbre, filtrables par type d'événement, ceux de la personne sélectionnée reliés dans l'ordre de sa vie.
- Badges sur les cases : mort pour la France (cocarde), décorations (🎖), pupilles de la Nation (⚑), bagnards (boulet) et saints canonisés (auréole), tirés des événements `died-for-france`, `decoration`, `ward`, `convict` et `canonization`.
- Sur téléphone : la barre d'outils passe sous l'arbre, la fiche s'ouvre par le bas et se ferme d'un glissement vers le bas, la case sélectionnée reste visible au-dessus.
- Installable comme une application (manifeste et icônes).
- Langue (français, anglais), apparence (système, clair, sombre) et thème au choix (Parchemin, Ardoise, Forêt, Catppuccin, Dracula, Miami'26 Bay et Sunset, Night Owl, Synthwave '84, Tokyo Night). Sur le serveur maison, ces réglages et la disposition de l'arbre suivent le compte d'un appareil à l'autre.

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
| `DEMO=1 npm run dev` | le même, sur l'arbre fictif même si `data/tree.json` existe |
| `npm run build` | build statique dans `dist/` (sans les données réelles) |
| `npm test` | tests (Vitest) |
| `npm run typecheck` | vérification des types |
| `npm run lint` | ESLint |
| `npm run check:data` | valide `data/tree.json` et l'arbre de démonstration |
| `npm run geocode` | ajoute les coordonnées des lieux à partir de leur code INSEE (envoie les seuls codes à geo.api.gouv.fr ; sauvegarde l'arbre avant) |
| `npm run check:private` | cherche des données personnelles dans les fichiers versionnés |
| `npm start` | serveur de partage, avec connexion (voir plus bas) |
| `npm run serve` | le même, supervisé : relancé s'il tombe, mis à jour depuis l'app |
| `npm run user -- add <nom>` | crée un compte ou change son mot de passe ; aussi `remove <nom>`, `list`, et `root <nom> <id>` pour la personne de référence du compte (sans id : celle de l'arbre) |

## Partager l'arbre à la maison

`npm start` lance un petit serveur Node, sans framework, qui sert le build et l'arbre réel derrière une page de connexion.

```sh
npm run build
npm run user -- add invite     # demande le mot de passe (8 caractères au moins)
npm start                      # http://<machine>:8789
```

- Les comptes sont dans `data/users.json` (mots de passe hachés avec scrypt, jamais versionné). Retirer un compte ou changer son mot de passe ferme aussitôt ses sessions.
- La session est un cookie signé, valable 30 jours. La clé de signature est créée au premier lancement dans `data/.session-secret` (ou fournie par `SESSION_SECRET`).
- Seuls `data/tree.json` et `data/media/` sont servis, jamais les comptes ni les sauvegardes (ni les autorisations OAuth, voir plus bas).
- Après cinq échecs de connexion en 15 minutes, une adresse attend 15 minutes.
- Variables : `PORT` (8789), `HOST` (0.0.0.0), `USERS_FILE`, `SESSION_SECRET`, `TRUST_PROXY=1`. Elles se mettent dans un fichier `.env` à la racine du clone (modèle : [.env.example](.env.example), jamais versionné), lu à chaque démarrage du serveur ; une variable déjà présente dans l'environnement l'emporte (la tâche Windows fixe ainsi `PORT`).
- Pour un accès depuis l'extérieur, placer le serveur derrière un reverse proxy en HTTPS (celui du NAS, Caddy…) avec `TRUST_PROXY=1` et `HOST=127.0.0.1` si le proxy tourne sur la même machine : le cookie devient alors `Secure`. En HTTP simple, réserver l'accès au réseau local.

### Démarrer avec la machine

Le serveur sert le `data/` du clone où il tourne : on l'installe là où l'arbre est tenu à jour. Après `npm run build` et un premier compte :

**Windows : tâche planifiée.** Dans un PowerShell ouvert **en administrateur** (seul l'enregistrement de la tâche le demande) :

```powershell
Set-Location <dossier du clone>
.\scripts\install-task.ps1              # ou -Port 8790, -TaskName <nom>
```

- La tâche démarre avec Windows, même sans ouverture de session, sous le compte de l'utilisateur et sans élévation. Le script demande pour cela le mot de passe Windows du compte (celui du compte Microsoft, pas le code PIN), que Windows conserve.
- Elle n'a pas de limite de durée (le Planificateur arrête sinon une tâche au bout de 72 h) et repart toutes les minutes si elle s'arrête.
- Le pare-feu reçoit une règle pour le port, sur les réseaux **privés** seulement : une tâche n'a pas de fenêtre où Windows pourrait demander l'autorisation.
- Relancer le script remplace la tâche.

| Action | Commande |
| --- | --- |
| suivre le journal | `Get-Content logs\server.log -Wait -Tail 50` |
| arrêter, relancer | `Stop-ScheduledTask -TaskName Genealogie`, `Start-ScheduledTask -TaskName Genealogie` |
| état | `Get-ScheduledTask -TaskName Genealogie` (`Running`) |
| retirer | `Unregister-ScheduledTask -TaskName Genealogie` (en administrateur) |

La tâche lance le superviseur (`npm run serve`) : voir « Mettre à jour depuis l'app ». Un nouveau build (`npm run build`) est servi aussitôt, sans relancer la tâche.

**Linux : service systemd.** Fichier `/etc/systemd/system/genealogie.service`, l'utilisateur du service possédant le clone :

```ini
[Unit]
Description=Arbre généalogique
After=network-online.target

[Service]
User=<utilisateur>
WorkingDirectory=<dossier du clone>
ExecStart=/usr/bin/node server/supervisor.ts
Environment=PORT=8789
Restart=always
RestartSec=60

[Install]
WantedBy=multi-user.target
```

Puis `sudo systemctl enable --now genealogie` ; le journal : `journalctl -u genealogie -f`.

### Mettre à jour depuis l'app

Lancé par `npm run serve` (ce que font la tâche Windows et le service systemd), le serveur est l'enfant d'un superviseur, `server/supervisor.ts`, qui le relance s'il tombe et applique les mises à jour.

- Dans les réglages (⚙), tout compte connecté voit le commit servi et ceux qui attendent sur `origin/main`, et peut lancer la mise à jour.
- La mise à jour : `git fetch`, avance rapide sur `origin/main`, `npm ci` si `package-lock.json` a changé, build, redémarrage. Si une étape échoue, le superviseur revient au commit d'avant, le reconstruit et redémarre. La page suit les étapes et se recharge à la fin.
- Le clone doit être sur `main`, sans modification locale qui gênerait l'avance rapide. L'avancement s'écrit dans `.state/update-status.json` (non versionné).
- Lancé par `npm start`, le serveur montre la version mais ne peut pas se mettre à jour.
- Le superviseur ne se met pas à jour lui-même : une modification de `server/supervisor.ts` demande de relancer la tâche ou le service.

### Interroger l'arbre depuis Claude (MCP)

Le serveur expose aussi l'arbre, en lecture seule, à un assistant IA par le [Model Context Protocol](https://modelcontextprotocol.io), sur `/mcp`. On peut alors demander à Claude, depuis claude.ai ou l'app mobile, « qui sont les arrière-grands-parents de … ? » ou « quelles sources appuient sa naissance ? ».

- Outils : `get_tree_overview` (titre, personne racine, effectifs, années, noms les plus fréquents), `search_persons` (par nom, accents ignorés, et par lieu), `get_person` (faits, notes, parents, unions, enfants, fratrie, sources citées avec leur niveau de confiance), `get_ancestors` (numéros Sosa), `get_descendants`. Aucun outil n'écrit.
- Chaque compte voit l'arbre tel qu'il l'a élagué : les branches qu'il a coupées n'apparaissent pas.
- Accès par OAuth 2.1, avec les comptes de l'app : à l'ajout du connecteur, la page de connexion du serveur s'ouvre et nomme l'application qui demande l'accès. Le jeton d'accès vaut une heure, le jeton de renouvellement 90 jours glissants. Retirer le compte ou changer son mot de passe coupe l'accès.
- Les autorisations accordées sont dans `data/oauth-grants.json` (empreintes seulement, jamais versionné). Le supprimer oblige chaque assistant à se reconnecter.
- Le serveur doit être joignable en HTTPS depuis Internet (reverse proxy avec `TRUST_PROXY=1` dans `.env`, voir plus haut) : les connecteurs de claude.ai appellent depuis les serveurs d'Anthropic.
- Ce que les outils renvoient part chez l'éditeur de l'assistant, le temps de la conversation.

Brancher un assistant :

- **claude.ai** (puis l'app mobile, qui suit le compte) : Paramètres → Connecteurs → Ajouter un connecteur personnalisé, adresse `https://<adresse publique>/mcp`, puis se connecter. Dans une organisation Claude, seul un propriétaire peut ajouter un connecteur personnalisé.
- **Claude Code** : `claude mcp add --transport http genealogie https://<adresse publique>/mcp`, puis `/mcp` pour se connecter.

## Les données

L'arbre réel est un fichier JSON unique, `data/tree.json`, accompagné de `data/media/` pour les photos et documents. Son format est décrit et validé par [src/model/schema.ts](src/model/schema.ts) ; [public/demo/tree.json](public/demo/tree.json) en est un exemple complet.

| Bloc | Contenu |
| --- | --- |
| `persons` | identité, événements (naissance, décès, profession, mort pour la France, décoration, pupille de la Nation…), récits, médias ; `portrait` désigne le média affiché en tête de la fiche (les autres médias, une tombe, un acte, n'y apparaissent jamais) ; `hidden: true` retire la personne de l'arbre, des cartes et de la recherche et la range dans « Autres unions » sur la fiche de ses partenaires |
| `unions` | un ou deux partenaires, type (mariage, PACS, union libre), événements, enfants avec la nature du lien |
| `sources` | type, titre, dépôt, cote, URL, date de consultation, niveau de confiance, transcription |
| `media` | fichiers de `data/media/` |

Les dates s'écrivent `AAAA`, `AAAA-MM` ou `AAAA-MM-JJ`, avec un qualificatif possible (vers, avant, après, entre). Chaque événement, chaque lien de filiation et chaque récit cite les identifiants des sources qui l'appuient.

Une union porte ses enfants. Une personne remariée a donc deux unions, un enfant de parent seul une union à un seul partenaire, et un enfant adopté par un beau-parent apparaît dans les deux unions, avec le lien `adopted` dans la seconde.

### Remplir l'arbre avec Claude Code

Le skill `arbre` ([.claude/skills/arbre/SKILL.md](.claude/skills/arbre/SKILL.md)) décrit la procédure d'édition : sauvegarde dans `data/backups/`, identifiants, sources obligatoires, validation. Il se déclenche quand on donne des informations à enregistrer, ou à la demande avec `/arbre`.

## Confidentialité

- `data/` est ignoré par git, à l'exception de son README.
- Le serveur de développement sert `data/tree.json` et `data/media/` sous `/data/` ; le build ne copie jamais `data/` dans `dist/`.
- Un hook de pre-commit ([scripts/check-private.mjs](scripts/check-private.mjs)) refuse tout fichier de `data/`, tout nom de famille présent dans `data/tree.json`, et toute valeur listée dans `.private-denylist` (fichier local, ignoré par git). Un second hook vérifie le message de commit.
- Les hooks s'activent avec `npm run hooks`, une fois par clone.
- Les exemples, tests et documents n'utilisent que des noms inventés.

## Organisation

```
src/model/        format de l'arbre (schéma zod) et sa validation
src/lib/          placement de l'arbre (ELK), relations, lignée et côtés, élagage, lieux, formats, recherche
src/components/   canevas, cartes, fiche d'une personne, en-tête, version du serveur
src/views/        vue de l'arbre
src/composables/  pan et zoom, glissement de la fiche
src/stores/       arbre chargé, vue, élagage, réglages (Pinia)
src/i18n/         langues
src/themes/       thèmes (variables CSS dans src/styles/app.css)
server/           serveur de partage : connexion, comptes, préférences par compte, MCP et OAuth, superviseur et mise à jour
scripts/          validation des données, géocodage, garde-fou anti-fuite, tâche planifiée Windows
public/demo/      arbre fictif
data/             données réelles, non versionnées
```

## Licence

Le code est sous licence MIT (voir [LICENSE](LICENSE)). Elle ne couvre que la technique : les données familiales, dans `data/`, ne sont pas dans le dépôt.

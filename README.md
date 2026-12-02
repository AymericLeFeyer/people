# People

Suivi de tes contacts : qui tu n'as pas vu depuis longtemps, anniversaires, cadeaux (Noël / anniversaires, groupés, reçus), synchro Google Agenda & Contacts.

## Lancer

```bash
npm install
npm run build        # compile l'interface dans dist/
npm start            # http://localhost:3000   (Node ≥ 24)
npm run demo         # même chose avec des données fictives, sur http://localhost:3100
```

Pour travailler sur l'interface (React + Vite, dans `web/`), lance le serveur (`npm run dev`) et, à côté, `npm run dev:web` : l'interface se recharge à chaque modification, sur http://localhost:5173, et appelle l'API du port 3000.

Les données sont dans `data/` (SQLite + photos) : copie ce dossier pour sauvegarder.

Au démarrage, une base d'une version précédente est mise à jour automatiquement, après une sauvegarde (origine « migration »). Les exports et sauvegardes d'une version précédente restent importables et restaurables.

En local (`npm start`), l'app n'écoute que sur `127.0.0.1` et peut tourner sans mot de passe.

## Déployer (Docker / Portainer)

Variables d'environnement de la stack (`docker-compose.yml`) :

| Variable | Rôle |
|---|---|
| `PEOPLE_PASSWORD_HASH` | **Obligatoire.** Empreinte du mot de passe, générée avec `docker run --rm -it ghcr.io/aymericlefeyer/people node server/hash-password.ts` |
| `PUBLIC_URL` | Adresse publique en `https://…` (cookie sécurisé, redirection OAuth Google) |
| `TZ` | Fuseau horaire (défaut `Europe/Paris`) |

Sans mot de passe, l'image refuse de démarrer. `PEOPLE_PASSWORD` (en clair) est aussi accepté, avec un avertissement. Changer le mot de passe déconnecte toutes les sessions. Après 5 essais ratés, la connexion est bloquée 30 s, puis un délai qui double jusqu'à 15 min.

## Fonctionnement

- **Groupes** : au départ Famille proche, Amis proches, Famille, Amis, Connaissances ; on peut en créer, les renommer, les réordonner ou les supprimer (leurs contacts restent, sans groupe). Chaque groupe a son seuil (en jours).
- **Override** : sur une fiche, « Fréquence perso » remplace le seuil du groupe pour cette personne.
- **À revoir** (dashboard) : contacts dont la dernière visite dépasse le seuil, triés par retard relatif.
- **Cadeaux** : par fiche, on indique si on offre un cadeau d'anniversaire et/ou de Noël. Un cadeau peut être pour plusieurs personnes. Il a un statut (idée → commandé → reçu → emballé → offert, avec les dates de commande et de réception), peut être **groupé** (une part par co-donateur, à montant fixé ou à parts égales, et un payeur), et on garde aussi ce qu'on a **reçu**.
- **Soldes** : pour les cadeaux groupés avec un payeur, ce que chacun me doit et ce que je dois ; un nom saisi en texte peut être rattaché à une fiche plus tard.
- **Noëls** : un Noël est un événement (date, libellé) avec ses invités ; on peut déplacer un invité, fusionner deux Noëls, ou reprendre ceux de l'an dernier.
- **Dashboard** : anniversaires des 30 prochains jours avec l'état du cadeau ; en novembre/décembre, une zone **Noël** (`/?noel=1` pour la forcer le reste de l'année).

## Google (Admin → Google Agenda & Contacts)

Il faut créer ton propre client OAuth (gratuit) : les étapes sont détaillées dans la page Admin.

| Sens | Quoi |
|---|---|
| Google → ici | Contacts (nom, email, tél., anniversaire, photo) ; événements passés dont un invité a l'email d'une fiche (ou dont le titre contient son nom complet) → visites |
| Ici → Google | rien : l'accès à l'agenda est en lecture seule |


## Tests

```bash
npm run typecheck    # serveur, tests et interface
npm test             # API, logique et migrations (npm run coverage : avec le seuil de couverture)
npm run build && npm run e2e   # parcours dans un vrai navigateur
```

Les tests d'API lancent le vrai serveur dans un dossier temporaire et passent par HTTP (voir `docs/adr/0004-tests-api-boite-noire.md`) ; la synchro Google est testée avec un faux Google, sans réseau.

Les tests de bout en bout (`e2e/`, Playwright) servent l'interface compilée sur une base vide. Sans navigateur Playwright installé, utilise celui de la machine : `PW_CHANNEL=msedge npm run e2e` (ou `chrome`), sinon `npx playwright install chromium`.

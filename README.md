# People

Suivi de tes contacts : qui tu n'as pas vu depuis longtemps, anniversaires, cadeaux (Noël / anniversaires, groupés, reçus), synchro Google Agenda & Contacts.

## Lancer

```bash
npm start            # http://localhost:3000   (Node ≥ 22.5, aucune dépendance à installer)
npm run demo         # même chose avec des données fictives, sur http://localhost:3100
```

Les données sont dans `data/` (SQLite + photos) : copie ce dossier pour sauvegarder.

En local (`npm start`), l'app n'écoute que sur `127.0.0.1` et peut tourner sans mot de passe.

## Déployer (Docker / Portainer)

Variables d'environnement de la stack (`docker-compose.yml`) :

| Variable | Rôle |
|---|---|
| `PEOPLE_PASSWORD_HASH` | **Obligatoire.** Empreinte du mot de passe, générée avec `docker run --rm -it ghcr.io/aymericlefeyer/people node hash-password.js` |
| `PUBLIC_URL` | Adresse publique en `https://…` (cookie sécurisé, redirection OAuth Google) |
| `TZ` | Fuseau horaire (défaut `Europe/Paris`) |

Sans mot de passe, l'image refuse de démarrer. `PEOPLE_PASSWORD` (en clair) est aussi accepté, avec un avertissement. Changer le mot de passe déconnecte toutes les sessions. Après 5 essais ratés, la connexion est bloquée 30 s, puis un délai qui double jusqu'à 15 min.

## Fonctionnement

- **Groupes** : Famille proche, Amis proches, Famille, Amis, Connaissances. Le seuil (en jours) de chaque groupe se règle dans **Admin**.
- **Override** : sur une fiche, « Fréquence perso » remplace le seuil du groupe pour cette personne.
- **À revoir** (dashboard) : contacts dont la dernière visite dépasse le seuil, triés par retard relatif.
- **Cadeaux** : par fiche, on indique si on offre un cadeau d'anniversaire et/ou de Noël. Chaque cadeau a un statut (idée → commandé → reçu → emballé → offert), peut être **groupé** (co-donateurs + ma part), et on garde aussi ce qu'on a **reçu**.
- **Dashboard** : anniversaires des 30 prochains jours avec l'état du cadeau ; en novembre/décembre, une zone **Noël** (`/?noel=1` pour la forcer le reste de l'année).

## Google (Admin → Google Agenda & Contacts)

Il faut créer ton propre client OAuth (gratuit) : les étapes sont détaillées dans la page Admin.

| Sens | Quoi |
|---|---|
| Google → ici | Contacts (nom, email, tél., anniversaire, photo) ; événements passés dont un invité a l'email d'une fiche (ou dont le titre contient son nom complet) → visites |
| Ici → Google | rien : l'accès à l'agenda est en lecture seule |


## Tests

```bash
npm test
```

Les tests lancent le vrai serveur dans un dossier temporaire et passent par l'API HTTP (voir `docs/adr/0004-tests-api-boite-noire.md`) ; la synchro Google est testée avec un faux Google, sans réseau. Les tests marqués `todo` décrivent des bugs connus, pas encore corrigés.

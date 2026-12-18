<div align="center">

<img src="web/public/people.svg" alt="" width="72" />

# People

**Ne laisse plus filer les gens qui comptent.**<br/>
Qui tu n’as pas vu depuis trop longtemps, les anniversaires qui approchent, et des Noëls sans oubli ni prise de tête.

[![CI](https://github.com/aymericlefeyer/people/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aymericlefeyer/people/actions/workflows/ci.yml)
[![Image Docker](https://github.com/aymericlefeyer/people/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/aymericlefeyer/people/actions/workflows/release.yml)
![Node ≥ 24](https://img.shields.io/badge/node-%E2%89%A5%2024-417e38?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-2b4593?logo=typescript&logoColor=white)
![Auto-hébergé](https://img.shields.io/badge/auto--h%C3%A9berg%C3%A9-SQLite%20%2B%20Docker-2f7a4d?logo=docker&logoColor=white)
[![Vibe Design](https://img.shields.io/badge/Vibe%20Design-1.9.0-0ea5e9)](https://github.com/AymericLeFeyer/vibe-design)

<br/>

<img src=".github/assets/controle.png" alt="Centre de contrôle : scan de l’entourage, « En bref » et indices" width="900" />

</div>

## Ce que ça fait

### 🛰️ Le centre de contrôle
Toi au centre, chaque personne suivie est un point : plus elle est loin, plus ça fait longtemps. L’anneau pointillé, c’est le seuil de son groupe ; un secteur par groupe, avec son étiquette dans un coin. À droite, « En bref » résume qui attend de tes nouvelles, les anniversaires et Noël, et les indices notent le lien, le rythme et l’avancement des cadeaux. Un clic sur un groupe, une personne ou un indice ouvre sa fiche.

<table>
<tr>
<td width="50%"><img src=".github/assets/controle-carte.png" alt="Fiche d’un groupe ouverte sur le scan" /></td>
<td width="50%"><img src=".github/assets/controle-clair.png" alt="Centre de contrôle en thème clair" /></td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

### 🤝 Garder le contact
Chaque groupe (famille proche, amis, connaissances…) a son **seuil** : au-delà, la personne passe dans « À revoir », triée par retard. Une visite ou un simple coup de fil se note en un clic, et l’agenda Google peut les remplir tout seul.

</td>
<td width="50%" valign="top">

### 🎂 Anniversaires
Les 90 prochains jours, avec l’état du cadeau (à trouver, idée, commandé, offert), ce que tu as déjà offert et ce que la personne aime.

</td>
</tr>
<tr>
<td valign="top">

### 🎄 Noël, enfin organisé
Plusieurs Noëls par an (réveillon chez les parents, Noël entre amis…), avec leurs invités. Coût pour toi, déjà dépensé, reste à dépenser, et qui n’a pas encore d’idée.

</td>
<td valign="top">

### 💸 Cadeaux à plusieurs
Un cadeau commun pour plusieurs personnes, des parts égales ou fixées, qui a payé, qui a remboursé. La page **Soldes** fait les comptes, au centime près.

</td>
</tr>
</table>

<img src=".github/assets/noel.png" alt="Page Noël : indicateurs de budget, avancement et cadeaux par invité" width="100%" />

<table>
<tr>
<td width="50%"><img src=".github/assets/anniversaires.png" alt="Anniversaires des 90 prochains jours" /></td>
<td width="50%"><img src=".github/assets/contacts.png" alt="Liste des contacts avec groupes et dernière visite" /></td>
</tr>
<tr>
<td><img src=".github/assets/calendrier-sombre.png" alt="Calendrier du mois en thème sombre" /></td>
<td><img src=".github/assets/soldes-sombre.png" alt="Soldes des cadeaux groupés en thème sombre" /></td>
</tr>
</table>

### 📱 Pensé pour le téléphone

<table>
<tr>
<td width="33%"><img src=".github/assets/mobile-accueil.png" alt="Centre de contrôle sur mobile" /></td>
<td width="33%"><img src=".github/assets/mobile-noel.png" alt="Noël sur mobile" /></td>
<td width="33%"><img src=".github/assets/mobile-cadeau.png" alt="Saisie d’un cadeau groupé sur mobile" /></td>
</tr>
</table>

Barre de navigation en bas, formulaires en feuille glissante, thème clair, sombre ou celui du système. L’app s’installe sur l’écran d’accueil.

### Et aussi

- **Google Agenda & Contacts**, en lecture seule : les contacts (nom, email, téléphone, anniversaire, photo) sont importés sans écraser ce que tu as saisi, et un événement passé avec quelqu’un devient une visite.
- **Calendrier** du mois : anniversaires (avec l’état du cadeau) et Noëls.
- **Historique** de tout ce que tu as offert et reçu, année par année.
- **Sauvegardes** automatiques chaque jour (les 7 dernières), et avant chaque import, restauration ou mise à jour. Téléchargeables, restaurables, supprimables.
- **Export / import** en un fichier, photos comprises, pour changer de machine.

## Testé à chaque modification

Chaque pull request et chaque commit sur `main` passent toute la suite. Le badge **CI** en haut de page donne l’état actuel ; la page de chaque exécution affiche le détail (tests réussis, couverture), avec les rapports en pièce jointe.

| Suite | Ce qui est vérifié | Dernier passage |
|---|---|---|
| Types | serveur, tests et interface en TypeScript strict | ✅ |
| API, logique, migrations | le vrai serveur, lancé dans un dossier vide et interrogé en HTTP ; entrées farfelues générées au hasard ; mise à jour des bases et des exports d’anciennes versions ; synchro Google contre un faux Google | ✅ 164 tests, 95,8 % des lignes |
| Navigateur (Playwright) | connexion, contact, cadeau groupé jusqu’aux soldes, Noël avec invité, thème, navigation mobile, aucune page qui déborde sur téléphone | ✅ 8 parcours |
| Dépendances | `npm audit` sur ce qui part en production | ✅ |

La sécurité est testée comme le reste : mot de passe obligatoire dès que l’app est exposée, blocage progressif après des essais ratés, cookie de session protégé, requêtes venant d’un autre site refusées, fichiers importés et photos vérifiés, en-têtes de sécurité (CSP stricte), aucun détail d’erreur interne envoyé au navigateur.

## Installer

### Docker / Portainer

L’image est construite par la CI et publiée sur GHCR. Crée une stack à partir de [`docker-compose.yml`](docker-compose.yml) et renseigne :

| Variable | Rôle |
|---|---|
| `PEOPLE_PASSWORD_HASH` | Empreinte du mot de passe (recommandé) : `docker run --rm -it ghcr.io/aymericlefeyer/people node server/hash-password.ts` |
| `PEOPLE_PASSWORD` | Ou le mot de passe en clair (accepté, avec un avertissement) |
| `PEOPLE_AGENT_TOKEN_HASH` | Facultatif : empreinte SHA-256 du jeton des agents IA (`printf %s "$JETON" \| shasum -a 256`). Avec `Authorization: Bearer <jeton>`, un agent lit les proches, cadeaux et calendrier, ajoute ou modifie une visite ; jamais de suppression ni d’administration |
| `PUBLIC_URL` | Adresse publique en `https://…` (cookie sécurisé, retour de connexion Google) |
| `TZ` | Fuseau horaire (défaut `Europe/Paris`) |
| `WEB_PORT` | Port exposé (défaut `3000`) |

Sans mot de passe, l’image refuse de démarrer. Après 5 essais ratés, la connexion est bloquée 30 s, puis un délai qui double jusqu’à 15 min ; changer le mot de passe déconnecte toutes les sessions. Les données (base SQLite, photos, sauvegardes) vivent dans le volume `people-data`.

Pour construire l’image soi-même : `docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build`.

### En local

```bash
npm install
npm run build        # compile l'interface dans dist/
npm start            # http://localhost:3000   (Node ≥ 24)
npm run demo         # avec des données fictives, sur http://localhost:3100
```

En local, l’app n’écoute que sur `127.0.0.1` et peut tourner sans mot de passe. Les données sont dans `data/`. Au démarrage, une base d’une version précédente est mise à jour automatiquement, après une sauvegarde.

### Google Agenda & Contacts

Il faut ton propre client OAuth Google (gratuit, quelques minutes) : les étapes, avec l’adresse de redirection à copier, sont dans **Admin**. L’accès est en lecture seule : rien n’est jamais écrit dans ton agenda.

## Développer

```bash
npm run dev          # serveur, relancé à chaque modification (port 3000)
npm run dev:web      # interface avec rechargement instantané, sur http://localhost:5173
```

| Dossier | Contenu |
|---|---|
| `server/` | API HTTP sans framework, SQLite intégré à Node (`node:sqlite`), validation zod |
| `shared/` | types, schémas et calculs communs au serveur et à l’interface |
| `web/` | interface React + Vite + Tailwind, composants Radix (dialogues et menus accessibles) |
| `test/` | tests d’API, de logique et de migrations (`node:test`) |
| `e2e/` | parcours Playwright sur l’interface compilée |

```bash
npm run typecheck    # tout le TypeScript
npm test             # API, logique, migrations (npm run coverage : avec le seuil de 90 %)
npm run build && npm run e2e
```

Sans navigateur Playwright installé, utilise celui de la machine : `PW_CHANNEL=msedge npm run e2e` (ou `chrome`), sinon `npx playwright install chromium`.

Les captures de ce README se refont avec `npm run screenshots` (mêmes options de navigateur), sur les données de démonstration.

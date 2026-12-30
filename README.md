# Sandy & Flav — site mariage (mfs)

Site statique HTML/CSS/JS, hébergé sur GitHub Pages. Trois parcours d’invitation cloisonnés, RSVP enregistrés dans Firebase Firestore (gratuit, plan Spark).

## Liens d’invitation

Remplacer la base si besoin (`https://zitdantes.github.io/mfs`).

| Parcours | Code | Lien |
|----------|------|------|
| Civil seul | `epinay` | https://zitdantes.github.io/mfs/?i=epinay |
| Religieux seul | `brosse` | https://zitdantes.github.io/mfs/?i=brosse |
| Les deux | `20ans` | https://zitdantes.github.io/mfs/?i=20ans |

Sans code valide, le site demande le code et ne liste aucun événement.

Le parcours est mémorisé en `localStorage` et l’URL garde `?i=…` (favoris, partage, refresh). Les liens internes propagent aussi ce paramètre.

- Un lien `?i=` **valide remplace** le parcours mémorisé (priorité URL).
- Pied de page : **Entrer un autre code** efface le stockage et réaffiche le formulaire.
- HTML injecté après coup (ex. écran succès RSVP) : appeler `MFSInvite.rewriteLinks(root)`.

## Activer GitHub Pages

1. Repo Settings → Pages
2. Source : Deploy from a branch
3. Branch : `main` / root (`/`)
4. Enregistrer, attendre 1–2 minutes

## Brancher le RSVP (Firebase, 5 minutes, gratuit)

Les invités écrivent directement dans une base Firestore. Aucune autorisation
personnelle à renouveler : la sécurité est assurée par les règles
([`firestore.rules`](firestore.rules)) — un invité peut seulement *ajouter* sa réponse.

1. https://console.firebase.google.com → **Créer un projet** (avec votre compte Google ;
   Google Analytics : non). Rester sur le plan gratuit **Spark**.
2. **Firestore Database** → Créer une base de données → mode **production**,
   emplacement `eur3 (europe-west)`.
3. Onglet **Règles** → coller [`firestore.rules`](firestore.rules), **remplacer l’adresse
   Gmail** par la/les vôtres (minuscules) → Publier.
4. **Authentication** → Commencer → méthode **Google** → Activer.
   Puis Paramètres → **Domaines autorisés** → ajouter `zitdantes.github.io`.
5. ⚙ **Paramètres du projet** → Vos applications → icône **Web `</>`** → nom libre
   (pas d’hébergement) → copier `apiKey`, `authDomain`, `projectId`, `appId`
   dans [`js/firebase-config.js`](js/firebase-config.js). Ces valeurs ne sont pas secrètes.
6. Commit + push.

### Consulter / exporter les réponses

Page privée : https://zitdantes.github.io/mfs/admin.html (non liée depuis le site,
non indexée). Connexion Google avec une adresse listée dans les règles.

- Totaux (civil, célébration, brunch, enfants par date) et tableau de toutes les réponses
- **Filtres** : recherche, présence, brunch, enfants, +1, allergies, à vérifier. Ils se cumulent ;
  le tableau, les totaux et l’export CSV suivent la sélection
- **Doublons possibles** : signalés sous le nom (même nom, e-mail, téléphone, ou +1 qui a
  répondu aussi). Rien n’est supprimé ni décompté automatiquement
- **Modifier** : corrige une réponse (déjà permis aux admins par les règles)
- **Télécharger (CSV)** : s’ouvre dans Excel ou Google Sheets (séparateur `;`)
- **Importer un CSV** : colonnes dans l’ordre ci-dessous (en-têtes libres) ; réimporter
  le même fichier ne crée pas de doublon.

Colonnes : `timestamp | parcours | evenement | nom | plus_un | plus_un_nom | email | telephone | participation | enfants | brunch | nb_enfants | allergies | message | id`

Le CSV téléchargé ajoute à la fin `enfants_civil`, `enfants_celebration`, `plus_un_civil` et
`plus_un_celebration`, calculées depuis `nb_enfants` et `plus_un`, ignorées à l’import.

### Si l’envoi échoue (réseau…)

- chaque envoi est tenté 3 fois (15 s max par essai) ;
- sinon la réponse est **gardée sur l’appareil de l’invité** (`localStorage`,
  clé `mfs-rsvp-outbox`) et renvoyée automatiquement à sa prochaine visite ;
  l’invité voit un écran de remerciement, jamais de message technique ;
- facultatif : `CONTACT_EMAIL` dans `js/rsvp.js` ajoute un bouton « Nous l’envoyer aussi par e-mail » ;
- chaque réponse a un `id` unique (= identifiant du document) : pas de doublon.

### Valeurs

- Invité civil seul : `evenement=civil`, `participation=oui|non`, `brunch` vide
- Invité religieux seul : `evenement=religieux`, `participation=oui|non`, `brunch=oui|non`
- Invité aux deux : `evenement=combined`, `participation=les-deux|civil|religieux|aucun`, `brunch` si célébration
- `plus_un` : `oui|non`, ou `civil|célébration` pour un invité présent aux deux dates (ex. `oui|non` = au civil
  seulement). Un simple `oui` sur une ancienne réponse « aux deux » compte pour les deux dates.
- Agenda : fichiers dans `assets/agenda/` et liens Google dans les pages ; à mettre à jour ensemble
  quand le lieu et l’heure de l’église seront connus.

- Enfants : `enfants=oui|non`. `nb_enfants` est un nombre, ou `civil|célébration` (ex. `2|0`)
  pour un invité présent aux deux dates. Les anciennes réponses « aux deux » n’ont qu’un nombre
  commun : `admin.html` le compte pour chaque date et affiche « (réponse commune) ».

Liste civil ≈ `participation` in (`oui`, `civil`, `les-deux`) selon le parcours.  
Liste religieux ≈ `participation` in (`oui`, `religieux`, `les-deux`).  
Liste brunch ≈ `brunch=oui`.

## Structure

```
index.html      Accueil
civil.html      5 juin 2027 + RSVP
religieux.html  17–18 juillet 2027 + RSVP
infos.html      Accès / repas / hébergements (filtrés)
css/styles.css
js/invite.js
js/rsvp.js
js/firebase-config.js
js/hebergements.js  Carte des hébergements (Leaflet + OpenStreetMap, sans clé ni compte)
vendor/leaflet/  Leaflet 1.9.4, copie locale
firestore.rules  Règles de sécurité Firestore
admin.html      Consultation / export des réponses (privée)
assets/
```

## Dev local

Ouvrir les fichiers via un serveur statique (recommandé) :

```bash
python3 -m http.server 8080
```

Puis http://localhost:8080/?i=20ans

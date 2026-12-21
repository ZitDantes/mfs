# Sandy & Flav — site mariage (mfs)

Site statique HTML/CSS/JS, hébergé sur GitHub Pages. Trois parcours d’invitation cloisonnés, RSVP vers Google Sheet via Apps Script.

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

## Brancher le RSVP (Google Sheet + Apps Script)

> Si Google affiche **This app is blocked** : c’est souvent le scope Spreadsheet
> (`openById` / projet isolé). Utilise un **script lié au Sheet** (ci-dessous).

1. Ouvre ton Google Sheet RSVP (feuille nommée `RSVP`)
2. En-têtes ligne 1 :

   `timestamp | parcours | evenement | nom | plus_un | plus_un_nom | email | telephone | participation | enfants | brunch | nb_enfants | allergies | message | id`

   (`id` en colonne O : identifiant envoyé par le site pour ignorer les doublons.)

   (`plus_un` = oui|non ; `plus_un_nom` = nom de l’accompagnant. Les libellés FR du Sheet peuvent différer, l’**ordre** des colonnes doit rester celui-ci.)

3. **Extensions → Apps Script** (depuis ce Sheet, pas un projet vide à part)
4. Colle [`gas/Code.gs`](gas/Code.gs)
5. Exécute **`testSheet`** une fois → autorise + mémorise l’ID du Sheet (nécessaire pour la Web App)
6. Déployer → Nouveau déploiement → **Application Web**
   - Exécuter en tant que : **Moi**
   - Qui a accès : **Tout le monde**
7. Après chaque modif du script : **Gérer les déploiements** → crayon → **Nouvelle version** → Déployer  
   (sinon le site continue d’appeler l’ancienne version)
8. Copier l’URL `…/exec` dans [`js/rsvp.js`](js/rsvp.js) → constante `GAS_URL`
9. Exécute **`installHealthCheck`** une fois → contrôle quotidien (voir plus bas)
10. Commit + push

### Quand l’autorisation Google saute

Le site encaisse les coupures :

- chaque envoi est tenté 3 fois (délai max 15 s par essai) ;
- si le Sheet reste injoignable, la réponse est **gardée sur l’appareil de l’invité**
  (`localStorage`, clé `mfs-rsvp-outbox`) et renvoyée automatiquement à sa prochaine
  visite sur n’importe quelle page ; l’invité voit un écran de remerciement, jamais
  de message technique ;
- facultatif : remplir `CONTACT_EMAIL` dans `js/rsvp.js` pour lui proposer aussi
  un bouton « Nous l’envoyer aussi par e-mail » ;
- le Sheet ignore les doublons grâce à la colonne `id`.

Pour être prévenu : `installHealthCheck` crée un contrôle chaque matin. Si
l’autorisation est retirée, Google envoie un e-mail d’échec
(« Summary of failures »). Il suffit alors d’ouvrir Apps Script depuis le Sheet
et d’exécuter **`testSheet`** pour réautoriser (pas besoin de redéployer).

Extracts : filtrer le Sheet puis Fichier → Télécharger → CSV.

- Invité civil seul : `evenement=civil`, `participation=oui|non`, `brunch` vide
- Invité religieux seul : `evenement=religieux`, `participation=oui|non`, `brunch=oui|non`
- Invité aux deux : `evenement=combined`, `participation=les-deux|civil|religieux|aucun`, `brunch` si célébration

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
gas/Code.gs
assets/
```

## Dev local

Ouvrir les fichiers via un serveur statique (recommandé) :

```bash
python3 -m http.server 8080
```

Puis http://localhost:8080/?i=20ans

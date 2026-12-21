/**
 * Sandy & Flav — RSVP → Google Sheet
 *
 * Script lié au Sheet (Extensions → Apps Script depuis le classeur).
 *
 * 1. Coller ce code
 * 2. Exécuter testSheet() UNE FOIS (autorise + mémorise l’ID du Sheet)
 * 3. Déployer / mettre à jour l’Application Web
 *    - Exécuter en tant que : Moi
 *    - Qui a accès : Tout le monde
 *    - Après chaque modif du code : Gérer les déploiements → crayon
 *      → Version = Nouvelle version → Déployer
 * Colonnes Sheet (ligne 1) — ordre STRICT :
 * timestamp | parcours | evenement | nom | plus_un | plus_un_nom |
 * email | telephone | participation | enfants | brunch | nb_enfants |
 * allergies | message | id
 *
 * id = identifiant unique envoyé par le site (anti-doublon quand
 * l’invité ou le site renvoie la même réponse). Colonne O, en dernier.
 *
 * ALERTE : exécuter installHealthCheck() UNE FOIS. Un contrôle tourne
 * ensuite chaque jour ; si l’autorisation Google saute, Google t’envoie
 * un e-mail « Summary of failures » : il suffit alors d’exécuter
 * testSheet() pour réautoriser. Les réponses des invités pendant la
 * coupure restent sur leur appareil et sont renvoyées automatiquement.
 *
 * plus_un = oui|non (vide si « à aucun »)
 * plus_un_nom = nom de l’accompagnant (vide si sans +1)
 *
 * 4. URL …/exec → js/rsvp.js (GAS_URL)
 * 5. Après chaque modif : nouvelle version du déploiement Web App
 *
 * En Web App, getActiveSpreadsheet() est souvent null : on utilise
 * donc l’ID enregistré par testSheet() + openById().
 */

var SHEET_NAME = "RSVP";
var PROP_SHEET_ID = "SHEET_ID";
var ID_COLUMN = 15; // colonne O
var DEDUPE_SCAN_ROWS = 300;

function getRsvpSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  if (!ss) {
    var id = PropertiesService.getScriptProperties().getProperty(PROP_SHEET_ID);
    if (!id) {
      throw new Error(
        "Sheet non lié. Exécute testSheet() une fois dans l’éditeur Apps Script."
      );
    }
    ss = SpreadsheetApp.openById(id);
  }

  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    throw new Error('Feuille "' + SHEET_NAME + '" introuvable.');
  }
  return sheet;
}

/** À exécuter une fois : droits + mémorisation de l’ID pour la Web App. */
function testSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error(
      "Ouvre Apps Script depuis le Sheet (Extensions → Apps Script), pas un projet isolé."
    );
  }

  PropertiesService.getScriptProperties().setProperty(PROP_SHEET_ID, ss.getId());

  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    throw new Error('Feuille "' + SHEET_NAME + '" introuvable.');
  }

  Logger.log("OK — classeur : " + ss.getName() + " (" + ss.getId() + ")");
  Logger.log("OK — feuille : " + sheet.getName());
  Logger.log("OK — lignes : " + sheet.getLastRow());
  Logger.log("ID mémorisé pour la Web App. Mets à jour le déploiement (nouvelle version).");
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var data = {};
    if (e && e.postData && e.postData.contents) {
      data = JSON.parse(e.postData.contents);
    }

    lock.waitLock(20000);
    var sheet = getRsvpSheet_();
    var id = String(data.id || "");

    if (id && alreadyRecorded_(sheet, id)) {
      return json_({ ok: true, duplicate: true });
    }

    sheet.appendRow([
      new Date().toISOString(),
      data.parcours || "",
      data.evenement || "",
      data.nom || "",
      data.plus_un || "",
      data.plus_un_nom || "",
      data.email || "",
      data.telephone || "",
      data.participation || "",
      data.enfants || "",
      data.brunch || "",
      data.nb_enfants || "",
      data.allergies || "",
      data.message || "",
      id,
    ]);
    SpreadsheetApp.flush();

    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (ignore) {}
  }
}

/** Vrai si cet id figure déjà parmi les dernières lignes. */
function alreadyRecorded_(sheet, id) {
  var last = sheet.getLastRow();
  if (last < 2) return false;
  var start = Math.max(2, last - DEDUPE_SCAN_ROWS + 1);
  var values = sheet.getRange(start, ID_COLUMN, last - start + 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]) === id) return true;
  }
  return false;
}

/**
 * Contrôle quotidien : lit le Sheet avec les mêmes droits que la Web App.
 * S’il échoue (autorisation retirée…), Google envoie un e-mail d’échec.
 */
function healthCheck() {
  var sheet = getRsvpSheet_();
  sheet.getLastRow();
}

/** À exécuter une fois : installe le contrôle quotidien (vers 8 h). */
function installHealthCheck() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "healthCheck") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("healthCheck").timeBased().everyDays(1).atHour(8).create();
  Logger.log("OK — contrôle quotidien installé.");
}

function doGet() {
  try {
    var sheet = getRsvpSheet_();
    return json_({
      ok: true,
      service: "mfs-rsvp",
      sheet: sheet.getName(),
      rows: sheet.getLastRow(),
    });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

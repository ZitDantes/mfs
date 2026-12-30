(function () {
  "use strict";

  /** Collection Firestore où sont rangées les réponses. */
  var COLLECTION = "rsvp";

  /** Champs envoyés (tous en texte), dans l’ordre de l’ancien Sheet. */
  var FIELDS = [
    "id",
    "timestamp",
    "parcours",
    "evenement",
    "nom",
    "plus_un",
    "plus_un_nom",
    "email",
    "telephone",
    "participation",
    "enfants",
    "brunch",
    "nb_enfants",
    "allergies",
    "message",
  ];

  /**
   * Adresse e-mail de secours (facultatif). Si elle est remplie et que
   * l’envoi vers la base échoue, l’invité peut nous envoyer sa réponse
   * par e-mail en un clic. Laisser vide pour masquer ce bouton.
   */
  var CONTACT_EMAIL = "";

  /** Réponses pas encore transmises, renvoyées à chaque visite. */
  var OUTBOX_KEY = "mfs-rsvp-outbox";
  var REQUEST_TIMEOUT_MS = 15000;
  var RETRY_DELAYS_MS = [0, 2000, 5000];

  var PARTICIPATION_LABELS = {
    oui: "Oui",
    non: "Non",
    "les-deux": "Aux deux événements",
    civil: "Mariage civil seulement (5 juin)",
    religieux: "Célébration seulement (17 juillet)",
    aucun: "À aucun des deux",
  };

  var EVENEMENT_LABELS = {
    civil: "Mariage civil",
    religieux: "Célébration",
    combined: "Les deux événements",
  };

  var CHILDREN_WHERE = {
    civil: " au mariage civil",
    religieux: " à la célébration",
  };

  function getInvite() {
    return (window.MFSInvite && window.MFSInvite.get && window.MFSInvite.get()) || null;
  }

  /**
   * Dates pour lesquelles on demande les enfants. Le formulaire commun a
   * un groupe de champs par date (suffixes _civil / _religieux) ; les
   * pages à un seul événement gardent des champs sans suffixe ("").
   */
  function childrenDates(evenement, participation) {
    if (!isComing(participation)) return [];
    if (evenement !== "combined") return [""];
    if (participation === "les-deux") return ["civil", "religieux"];
    return [participation];
  }

  function childrenField(name, date) {
    return date ? name + "_" + date : name;
  }

  function toggleChildren(form) {
    var selected = form.querySelector('input[name="participation"]:checked');
    var dates = childrenDates(
      form.getAttribute("data-evenement") || "",
      selected ? selected.value : ""
    );

    form.querySelectorAll("[data-enfants-date]").forEach(function (el) {
      el.hidden = dates.indexOf(el.getAttribute("data-enfants-date")) === -1;
    });

    form.querySelectorAll("[data-enfants-nb]").forEach(function (el) {
      var date = el.getAttribute("data-enfants-nb");
      var yes = form.querySelector(
        'input[name="' + childrenField("enfants", date) + '"][value="oui"]'
      );
      var nb = el.querySelector("input");
      var show = dates.indexOf(date) !== -1 && !!(yes && yes.checked);
      el.hidden = !show;
      nb.required = show;
      if (!show) nb.value = "";
    });
  }

  /**
   * Regroupe les réponses « enfants » dans les deux champs de la base.
   * Aux deux événements : nb_enfants = "civil|célébration" (ex. "2|0").
   * Sinon : un simple nombre. On garde ces champs pour ne pas avoir à
   * republier les règles Firestore, qui refusent tout champ inconnu.
   */
  function collectChildren(data, dates) {
    var counts = [];
    var any = false;
    for (var i = 0; i < dates.length; i++) {
      var answer = data.get(childrenField("enfants", dates[i]));
      var where = dates.length > 1 ? CHILDREN_WHERE[dates[i]] : "";
      if (!answer) {
        return {
          error: "Indiquez si vous venez avec ou sans enfants" + where + ".",
        };
      }
      var n = 0;
      if (answer === "oui") {
        n = Number(data.get(childrenField("nb_enfants", dates[i])));
        if (!(n >= 1 && n <= 20) || n % 1 !== 0) {
          return {
            error: "Indiquez le nombre d’enfants" + where + " (de 1 à 20).",
          };
        }
        any = true;
      }
      counts.push(n);
    }
    return {
      enfants: dates.length ? (any ? "oui" : "non") : "",
      nb_enfants: any ? counts.join("|") : "",
    };
  }

  var PLUS_UN_WHERE = {
    "oui|oui": "aux deux événements",
    "oui|non": "au mariage civil seulement",
    "non|oui": "à la célébration seulement",
  };

  /** Le +1 est demandé par date seulement si l’invité vient aux deux. */
  function asksPlusUnDates(evenement, participation) {
    return evenement === "combined" && participation === "les-deux";
  }

  function togglePlusUn(form) {
    var yes = form.querySelector('input[name="plus_un"][value="oui"]');
    var fields = form.querySelector(".plus1-fields");
    var nom = form.querySelector('input[name="plus_un_nom"]');
    if (!fields) return;

    var show = !!(yes && yes.checked);
    fields.hidden = !show;
    if (nom) {
      nom.required = show;
      if (!show) nom.value = "";
    }

    var dates = form.querySelector("[data-plus1-dates]");
    if (dates) {
      var selected = form.querySelector('input[name="participation"]:checked');
      var showDates =
        show &&
        asksPlusUnDates(
          form.getAttribute("data-evenement") || "",
          selected ? selected.value : ""
        );
      dates.hidden = !showDates;
      if (!showDates) {
        dates.querySelectorAll("input").forEach(function (input) {
          input.checked = false;
        });
      }
    }
  }

  function setStatus(form, message, kind) {
    var el = form.querySelector(".form__status");
    if (!el) return;
    el.textContent = message || "";
    el.classList.remove("is-ok", "is-err");
    if (kind) el.classList.add(kind);
  }

  function isComing(participation) {
    return (
      participation === "oui" ||
      participation === "civil" ||
      participation === "religieux" ||
      participation === "les-deux"
    );
  }

  function collectPayload(form) {
    var invite = getInvite();
    var data = new FormData(form);
    var participation = String(data.get("participation") || "");
    var evenement = form.getAttribute("data-evenement") || "";
    var coming = isComing(participation);
    var children = collectChildren(data, childrenDates(evenement, participation));
    var brunch = "";

    if (
      evenement === "religieux" ||
      (evenement === "combined" &&
        (participation === "religieux" || participation === "les-deux"))
    ) {
      brunch = String(data.get("brunch") || "");
    }

    var plusUn = coming ? String(data.get("plus_un") || "") : "";
    var plusUnNom = String(data.get("plus_un_nom") || "").trim();
    var withPlusUn = plusUn === "oui";
    // Invité aux deux dates : plus_un = "civil|célébration" (ex. "oui|non").
    // Même champ qu’avant, pour ne pas republier les règles Firestore.
    if (withPlusUn && asksPlusUnDates(evenement, participation)) {
      plusUn = String(data.get("plus_un_dates") || "");
    }

    return {
      id: makeId(),
      timestamp: new Date().toISOString(),
      parcours: invite ? invite.id : "",
      evenement: evenement,
      nom: String(data.get("nom") || "").trim(),
      plus_un: plusUn,
      plus_un_nom: withPlusUn ? plusUnNom : "",
      email: String(data.get("email") || "").trim(),
      telephone: String(data.get("telephone") || "").trim(),
      participation: participation,
      brunch: brunch,
      enfants: children.enfants || "",
      nb_enfants: children.nb_enfants || "",
      allergies: String(data.get("allergies") || "").trim(),
      message: String(data.get("message") || "").trim(),
    };
  }

  function validate(payload, form) {
    if (!payload.nom) return "Indiquez votre nom.";
    if (!payload.email && !payload.telephone) {
      return "Indiquez un e-mail ou un téléphone, pour pouvoir vous joindre.";
    }
    if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
      return "Vérifiez votre adresse e-mail.";
    }
    if (payload.telephone && payload.telephone.replace(/\D/g, "").length < 8) {
      return "Vérifiez votre numéro de téléphone.";
    }
    if (!payload.participation) return "Indiquez votre participation.";

    if (isComing(payload.participation)) {
      var children = collectChildren(
        new FormData(form),
        childrenDates(payload.evenement, payload.participation)
      );
      if (children.error) return children.error;
      var plusUn = new FormData(form).get("plus_un");
      if (!plusUn) return "Indiquez si vous venez avec un +1.";
      if (plusUn === "oui" && !payload.plus_un_nom) {
        return "Indiquez le nom de votre +1.";
      }
      if (!payload.plus_un) return "Indiquez à quelles dates vient votre +1.";
    }

    var brunchFields = form.querySelectorAll('input[name="brunch"]');
    if (brunchFields.length) {
      var evenement = payload.evenement;
      var needsBrunch =
        evenement === "religieux" ||
        (evenement === "combined" &&
          (payload.participation === "religieux" ||
            payload.participation === "les-deux"));
      if (needsBrunch && !payload.brunch) {
        return "Indiquez si vous serez présents au brunch du dimanche.";
      }
    }

    return "";
  }

  function clearGuestDetails(form) {
    form.querySelectorAll('input[name^="enfants"]').forEach(function (input) {
      input.checked = false;
    });
    form.querySelectorAll('input[name="plus_un"]').forEach(function (input) {
      input.checked = false;
    });
    var plusNom = form.querySelector('input[name="plus_un_nom"]');
    if (plusNom) {
      plusNom.value = "";
      plusNom.required = false;
    }
  }

  function toggleAttendanceFields(form) {
    var selected = form.querySelector('input[name="participation"]:checked');
    var participation = selected ? selected.value : "";
    var evenement = form.getAttribute("data-evenement") || "";
    var coming = isComing(participation);

    form.querySelectorAll("[data-if-coming]").forEach(function (el) {
      el.hidden = !coming;
    });

    if (!coming) clearGuestDetails(form);

    var showBrunch =
      evenement === "religieux" ||
      (evenement === "combined" &&
        (participation === "religieux" || participation === "les-deux"));

    form.querySelectorAll("[data-if-brunch]").forEach(function (el) {
      el.hidden = !showBrunch;
    });

    var showMeals =
      evenement === "religieux" ||
      (evenement === "combined" &&
        (participation === "religieux" || participation === "les-deux"));

    form.querySelectorAll("[data-if-meals]").forEach(function (el) {
      el.hidden = !showMeals;
      if (!showMeals) {
        var allergy = el.querySelector('input[name="allergies"]');
        if (allergy) allergy.value = "";
      }
    });

    toggleChildren(form);
    if (coming) {
      togglePlusUn(form);
    } else {
      var plus1Fields = form.querySelector(".plus1-fields");
      if (plus1Fields) plus1Fields.hidden = true;
    }
  }

  function participationLabel(payload) {
    if (payload.evenement === "civil" || payload.evenement === "religieux") {
      var eventName = EVENEMENT_LABELS[payload.evenement] || payload.evenement;
      return (
        eventName +
        " — " +
        (PARTICIPATION_LABELS[payload.participation] || payload.participation)
      );
    }
    return PARTICIPATION_LABELS[payload.participation] || payload.participation;
  }

  function buildRecapRows(payload) {
    var rows = [
      { label: "Nom", value: payload.nom },
      { label: "Participation", value: participationLabel(payload) },
    ];

    if (payload.plus_un) {
      rows.splice(1, 0, {
        label: "+1",
        value:
          payload.plus_un === "non"
            ? "Sans accompagnant"
            : payload.plus_un_nom +
              (PLUS_UN_WHERE[payload.plus_un]
                ? " (" + PLUS_UN_WHERE[payload.plus_un] + ")"
                : ""),
      });
    }

    if (payload.brunch) {
      rows.push({
        label: "Brunch du dimanche 18",
        value: payload.brunch === "oui" ? "Oui" : "Non",
      });
    }

    var perDate = String(payload.nb_enfants || "").split("|");
    if (perDate.length === 2) {
      ["civil", "religieux"].forEach(function (date, i) {
        rows.push({
          label: "Enfants" + CHILDREN_WHERE[date],
          value:
            perDate[i] === "0"
              ? "Sans enfants"
              : "Avec enfants (" + perDate[i] + ")",
        });
      });
    } else if (payload.enfants) {
      rows.push({
        label: "Enfants",
        value:
          payload.enfants === "oui"
            ? "Avec enfants (" + payload.nb_enfants + ")"
            : "Sans enfants",
      });
    }

    if (payload.email) rows.push({ label: "E-mail", value: payload.email });
    if (payload.telephone) {
      rows.push({ label: "Téléphone", value: payload.telephone });
    }
    if (payload.allergies) {
      rows.push({ label: "Allergies / régimes", value: payload.allergies });
    }
    if (payload.message) {
      rows.push({ label: "Message", value: payload.message });
    }

    return rows;
  }

  function getOrCreateRecap(form) {
    var recap = form.querySelector(".form__recap");
    if (recap) return recap;

    recap = document.createElement("div");
    recap.className = "form__recap";
    recap.hidden = true;
    recap.innerHTML =
      '<div class="form__recap-stamp" aria-hidden="true">' +
      '<span class="form__recap-stamp-inner">' +
      "<strong>Pret a envoyer</strong>" +
      "<em>Sandy &amp; Flav</em>" +
      "</span></div>" +
      "<h3></h3>" +
      '<p class="form__recap-lead"></p>' +
      '<ul class="form__recap-list"></ul>' +
      '<div class="form__recap-actions">' +
      '<button type="button" class="btn btn--outline form__recap-edit">Modifier</button>' +
      '<button type="button" class="btn form__recap-confirm"></button>' +
      "</div>";

    form.appendChild(recap);
    recap.querySelector("h3").textContent = "Récapitulatif de vos réponses";
    recap.querySelector(".form__recap-lead").textContent =
      "Vérifiez les informations ci-dessous avant l’envoi définitif.";
    recap.querySelector(".form__recap-confirm").textContent = "Confirmer l’envoi";
    recap.querySelector(".form__recap-stamp strong").textContent =
      "Prêt à envoyer";
    recap.querySelector(".form__recap-stamp em").textContent = "Sandy & Flav";

    recap.querySelector(".form__recap-edit").addEventListener("click", function () {
      hideRecap(form);
    });

    recap
      .querySelector(".form__recap-confirm")
      .addEventListener("click", function () {
        confirmRecap(form);
      });

    return recap;
  }

  function hideFormFields(form) {
    Array.prototype.forEach.call(form.children, function (child) {
      if (
        child.classList.contains("form__recap") ||
        child.classList.contains("form__success") ||
        child.classList.contains("form__status")
      ) {
        return;
      }
      child.dataset.wasHidden = child.hidden ? "1" : "0";
      child.hidden = true;
    });
  }

  function restoreFormFields(form) {
    Array.prototype.forEach.call(form.children, function (child) {
      if (
        child.classList.contains("form__recap") ||
        child.classList.contains("form__success") ||
        child.classList.contains("form__status")
      ) {
        return;
      }
      if (child.dataset.wasHidden === "0") child.hidden = false;
      else if (child.dataset.wasHidden === "1") child.hidden = true;
      delete child.dataset.wasHidden;
    });
    toggleAttendanceFields(form);
  }

  function getOrCreateSuccess(form) {
    var success = form.querySelector(".form__success");
    if (success) return success;

    success = document.createElement("div");
    success.className = "form__success";
    success.hidden = true;
    success.innerHTML =
      '<div class="form__success-glow" aria-hidden="true"></div>' +
      '<div class="form__success-stamp" aria-hidden="true">' +
      '<span class="form__success-stamp-inner">' +
      "<strong></strong><em></em>" +
      "</span></div>" +
      '<p class="form__success-eyebrow"></p>' +
      "<h3></h3>" +
      '<p class="form__success-text"></p>' +
      '<div class="form__success-ornament" aria-hidden="true">' +
      "<span></span><span></span><span></span>" +
      "</div>" +
      '<div class="form__success-actions">' +
      '<a class="btn" data-success-home href="index.html">Retour a l accueil</a>' +
      '<a class="btn btn--outline" data-success-infos href="infos.html">Infos pratiques</a>' +
      "</div>";

    form.appendChild(success);
    success.querySelector(".form__success-stamp strong").textContent = "Bien reçu";
    success.querySelector(".form__success-stamp em").textContent = "Sandy & Flav";
    success.querySelector(".form__success-eyebrow").textContent = "Confirmation";
    success.querySelector("h3").textContent = "Merci";
    success.querySelector("[data-success-home]").textContent = "Retour à l’accueil";

    // Liens créés après le boot : propager ?i= via le contrat MFSInvite.
    if (window.MFSInvite && window.MFSInvite.rewriteLinks) {
      window.MFSInvite.rewriteLinks(success);
    }

    return success;
  }

  function showSuccess(form, payload) {
    var recap = form.querySelector(".form__recap");
    if (recap) recap.hidden = true;

    var success = getOrCreateSuccess(form);
    var firstName = (payload.nom || "").trim().split(/\s+/)[0];
    var text = success.querySelector(".form__success-text");
    text.textContent =
      "Merci" +
      (firstName ? " " + firstName : "") +
      " — votre réponse a bien été envoyée. " +
      (isComing(payload.participation)
        ? "On a hâte de célébrer avec vous."
        : "Vous allez nous manquer, et nous penserons à vous.");

    Array.prototype.forEach.call(form.children, function (child) {
      if (child === success) return;
      child.hidden = true;
    });
    success.hidden = false;
    setStatus(form, "", null);

    var section = form.closest("section");
    if (section) {
      var eyebrow = section.querySelector(".section__eyebrow");
      var title = section.querySelector(".section__title");
      var lead = section.querySelector(".section__lead");
      if (eyebrow) eyebrow.hidden = true;
      if (title) title.hidden = true;
      if (lead) lead.hidden = true;
    }

    success.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function showRecap(form, payload) {
    var recap = getOrCreateRecap(form);
    var list = recap.querySelector(".form__recap-list");
    list.innerHTML = "";

    buildRecapRows(payload).forEach(function (row) {
      var li = document.createElement("li");
      var label = document.createElement("span");
      var value = document.createElement("span");
      label.className = "label";
      value.className = "value";
      label.textContent = row.label;
      value.textContent = row.value;
      li.appendChild(label);
      li.appendChild(value);
      list.appendChild(li);
    });

    form._rsvpPayload = payload;
    hideFormFields(form);
    recap.hidden = false;
    setStatus(form, "", null);
    recap.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function hideRecap(form) {
    var recap = form.querySelector(".form__recap");
    if (recap) recap.hidden = true;
    form._rsvpPayload = null;
    restoreFormFields(form);
  }

  async function confirmRecap(form) {
    var payload = form._rsvpPayload;
    if (!payload) return;

    var confirmBtn = form.querySelector(".form__recap-confirm");
    var editBtn = form.querySelector(".form__recap-edit");
    if (confirmBtn) confirmBtn.disabled = true;
    if (editBtn) editBtn.disabled = true;
    setStatus(form, "Envoi en cours…", null);

    try {
      await submitWithRetry(payload, function (attempt) {
        if (attempt > 1) setStatus(form, "Envoi en cours… (nouvel essai)", null);
      });
      removeFromOutbox(payload.id);
      form._rsvpPayload = null;
      showSuccess(form, payload);
    } catch (err) {
      // Détail technique pour nous (console), jamais affiché à l’invité.
      if (window.console && console.warn) {
        console.warn("[RSVP] envoi impossible, mise en attente :", err);
      }
      addToOutbox(payload);
      form._rsvpPayload = null;
      showPending(form, payload);
    } finally {
      if (confirmBtn) confirmBtn.disabled = false;
      if (editBtn) editBtn.disabled = false;
    }
  }

  function makeId() {
    try {
      if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    } catch (e) {
      // ignore
    }
    return (
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2, 10) +
      Math.random().toString(36).slice(2, 10)
    );
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  /**
   * Plusieurs essais espacés : une coupure réseau ou un hoquet de Google
   * ne fait plus échouer l’envoi. La base ignore les doublons grâce à
   * payload.id (identifiant du document Firestore).
   */
  async function submitWithRetry(payload, onAttempt) {
    var lastErr = null;
    for (var i = 0; i < RETRY_DELAYS_MS.length; i++) {
      if (RETRY_DELAYS_MS[i]) await sleep(RETRY_DELAYS_MS[i]);
      if (onAttempt) onAttempt(i + 1);
      try {
        return await submitToFirestore(payload);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("Envoi impossible");
  }

  function firebaseConfig() {
    var cfg = window.MFS_FIREBASE || {};
    if (!cfg.apiKey || !cfg.projectId) {
      throw new Error("Configuration Firebase manquante (js/firebase-config.js)");
    }
    return cfg;
  }

  /**
   * Écrit la réponse dans Firestore (API REST, sans bibliothèque).
   * L’identifiant du document est payload.id : renvoyer la même réponse
   * ne crée jamais de doublon.
   */
  async function submitToFirestore(payload) {
    var cfg = firebaseConfig();
    var url =
      "https://firestore.googleapis.com/v1/projects/" +
      encodeURIComponent(cfg.projectId) +
      "/databases/(default)/documents/" +
      COLLECTION +
      "/" +
      encodeURIComponent(payload.id) +
      "?key=" +
      encodeURIComponent(cfg.apiKey);

    var fields = {};
    FIELDS.forEach(function (key) {
      fields[key] = { stringValue: String(payload[key] == null ? "" : payload[key]) };
    });

    var controller = window.AbortController ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () {
          controller.abort();
        }, REQUEST_TIMEOUT_MS)
      : null;

    try {
      var res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: fields }),
        signal: controller ? controller.signal : undefined,
      });
      if (!res.ok) {
        var detail = "";
        try {
          detail = (await res.json()).error.message;
        } catch (e) {
          detail = "";
        }
        throw new Error("Firestore HTTP " + res.status + (detail ? " — " + detail : ""));
      }
      return true;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /* ---------- File d’attente locale (réponses non transmises) ---------- */

  function readOutbox() {
    try {
      var raw = localStorage.getItem(OUTBOX_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function writeOutbox(list) {
    try {
      if (list.length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(list));
      else localStorage.removeItem(OUTBOX_KEY);
    } catch (e) {
      // Stockage indisponible : rien à faire de plus.
    }
  }

  function addToOutbox(payload) {
    var list = readOutbox().filter(function (item) {
      return item && item.id !== payload.id;
    });
    list.push(payload);
    writeOutbox(list);
  }

  function removeFromOutbox(id) {
    var list = readOutbox();
    var next = list.filter(function (item) {
      return item && item.id !== id;
    });
    if (next.length !== list.length) writeOutbox(next);
  }

  var flushing = false;

  /** Renvoie en silence les réponses restées en attente sur cet appareil. */
  async function flushOutbox() {
    if (flushing) return;
    var list = readOutbox();
    if (!list.length) return;
    flushing = true;
    try {
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        if (!item || !item.id) continue;
        try {
          await submitToFirestore(item);
          removeFromOutbox(item.id);
        } catch (err) {
          // Toujours indisponible : on réessaiera à la prochaine visite.
          return;
        }
      }
    } finally {
      flushing = false;
    }
  }

  function mailtoHref(payload) {
    var lines = buildRecapRows(payload).map(function (row) {
      return row.label + " : " + row.value;
    });
    var subject = "RSVP mariage — " + (payload.nom || "");
    return (
      "mailto:" +
      CONTACT_EMAIL +
      "?subject=" +
      encodeURIComponent(subject) +
      "&body=" +
      encodeURIComponent(lines.join("\n"))
    );
  }

  /**
   * L’envoi a échoué malgré les nouveaux essais : la réponse est gardée
   * sur l’appareil et renvoyée automatiquement plus tard. Pas de message
   * technique pour l’invité.
   */
  function showPending(form, payload) {
    showSuccess(form, payload);
    var success = form.querySelector(".form__success");
    if (!success) return;

    success.classList.add("is-pending");
    success.querySelector(".form__success-stamp strong").textContent = "En route";
    success.querySelector(".form__success-eyebrow").textContent =
      "Réponse enregistrée";
    var firstName = (payload.nom || "").trim().split(/\s+/)[0];
    success.querySelector("h3").textContent = firstName
      ? "Merci " + firstName
      : "Merci";
    success.querySelector(".form__success-text").textContent =
      "Votre réponse est bien gardée sur cet appareil. Notre carnet de " +
      "réponses est momentanément injoignable : elle lui sera transmise " +
      "automatiquement lors de votre prochaine visite sur le site.";

    var actions = success.querySelector(".form__success-actions");
    var existing = success.querySelector("[data-success-mail]");
    if (existing) existing.remove();
    if (CONTACT_EMAIL && actions) {
      var mail = document.createElement("a");
      mail.className = "btn btn--outline";
      mail.setAttribute("data-success-mail", "");
      mail.href = mailtoHref(payload);
      mail.textContent = "Nous l’envoyer aussi par e-mail";
      actions.appendChild(mail);
    }
  }

  function bindForm(form) {
    getOrCreateRecap(form);

    form.querySelectorAll('input[name^="enfants"]').forEach(function (input) {
      input.addEventListener("change", function () {
        toggleChildren(form);
      });
    });
    form.querySelectorAll('input[name="plus_un"]').forEach(function (input) {
      input.addEventListener("change", function () {
        togglePlusUn(form);
      });
    });
    form.querySelectorAll('input[name="participation"]').forEach(function (input) {
      input.addEventListener("change", function () {
        toggleAttendanceFields(form);
      });
    });
    toggleAttendanceFields(form);
    togglePlusUn(form);

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      setStatus(form, "", null);

      var payload = collectPayload(form);
      var error = validate(payload, form);
      if (error) {
        setStatus(form, error, "is-err");
        return;
      }

      showRecap(form, payload);
    });
  }

  function init() {
    document.querySelectorAll("form.rsvp-form").forEach(bindForm);
    flushOutbox();
    window.addEventListener("online", flushOutbox);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

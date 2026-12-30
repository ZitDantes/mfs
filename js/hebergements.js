/* Carte des hébergements (infos.html) : Leaflet + OpenStreetMap, sans clé ni
   compte. Rien n’est chargé tant que l’invité n’a pas choisi « Carte ».
   Les repères viennent des fiches de la liste (data-lat / data-lng). */
(function () {
  "use strict";

  var LEAFLET = "vendor/leaflet/leaflet";
  var TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

  var section = document.getElementById("hebergements");
  if (!section) return;
  var toggle = section.querySelector("[data-view-toggle]");
  var list = section.querySelector("[data-view-list]");
  var mapView = section.querySelector("[data-view-map]");
  var canvas = section.querySelector("[data-map]");
  var status = section.querySelector("[data-map-status]");
  var buttons = toggle.querySelectorAll("button");
  var map = null;
  var loading = null;

  function loadLeaflet() {
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = LEAFLET + ".css";
      css.onerror = reject;
      css.onload = function () {
        var js = document.createElement("script");
        js.src = LEAFLET + ".js";
        js.onload = resolve;
        js.onerror = reject;
        document.head.appendChild(js);
      };
      document.head.appendChild(css);
    });
    loading.catch(function () {
      loading = null; // permet de réessayer
    });
    return loading;
  }

  function popupFor(place) {
    var box = document.createElement("div");
    var name = document.createElement("strong");
    name.textContent = place.dataset.name || place.querySelector("h3").textContent;
    box.appendChild(name);
    var distance = place.querySelector("[data-distance]");
    if (distance) {
      var line = document.createElement("div");
      line.textContent = distance.textContent;
      box.appendChild(line);
    }
    place.querySelectorAll("a").forEach(function (link) {
      box.appendChild(link.cloneNode(true));
    });
    return box;
  }

  function buildMap() {
    var L = window.L;
    map = L.map(canvas, { scrollWheelZoom: false });
    L.tileLayer(TILES, {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    }).addTo(map);

    var points = [];
    section.querySelectorAll("[data-lat]").forEach(function (place) {
      var point = [Number(place.dataset.lat), Number(place.dataset.lng)];
      var venue = place.hasAttribute("data-venue");
      var popup = popupFor(place);
      points.push(point);
      L.marker(point, {
        title: popup.firstChild.textContent,
        alt: popup.firstChild.textContent,
        zIndexOffset: venue ? 1000 : 0,
        icon: L.divIcon({
          className: "map-pin" + (venue ? " map-pin--venue" : ""),
          html: "<span></span>",
          iconSize: [28, 28],
          iconAnchor: [14, 34],
          popupAnchor: [0, -32],
        }),
      })
        .bindPopup(popup)
        .addTo(map);
    });
    map.fitBounds(points, { padding: [40, 40] });
  }

  function show(view) {
    var isMap = view === "map";
    list.hidden = isMap;
    mapView.hidden = !isMap;
    buttons.forEach(function (button) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.view === view)
      );
    });
    if (!isMap || map) return;

    status.textContent = "Chargement de la carte…";
    loadLeaflet()
      .then(function () {
        if (mapView.hidden) return;
        if (!map) buildMap();
        status.textContent = "";
      })
      .catch(function () {
        status.textContent =
          "La carte n’a pas pu se charger. Les adresses restent dans la liste.";
      });
  }

  buttons.forEach(function (button) {
    button.addEventListener("click", function () {
      show(button.dataset.view);
    });
  });
  toggle.hidden = false;
})();

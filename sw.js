// ManiTract — garde tout le site en cache pour lire hors ligne. La version change à chaque construction qui change un fichier.
var CACHE = "manitract-dedaab5aa8eb";
var FICHIERS = [
  "./",
  "app.js",
  "confidentialite.html",
  "donnees.json",
  "graphes/2019-et-2026-bilan.svg",
  "graphes/2019-et-2026-democratie.svg",
  "graphes/2019-et-2026-ecologie.svg",
  "graphes/2019-et-2026-fiscalite.svg",
  "graphes/2019-et-2026-organisation-etat.svg",
  "icone-144.png",
  "icone-192.png",
  "icone-48.png",
  "icone-512.png",
  "icone-72.png",
  "icone-96.png",
  "icone-maskable-192.png",
  "icone-maskable-512.png",
  "icone-mono-512.png",
  "icone.svg",
  "index.html",
  "manifest.webmanifest",
  "qr-depot.svg",
  "styles.css"
];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FICHIERS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (cles) {
    return Promise.all(cles.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = new URL(e.request.url);
  if (url.origin !== location.origin) return;   // les liens vers le cahier passent par le réseau, jamais par le cache
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (reponse) {
    return reponse || fetch(e.request).then(function (r) {
      var copie = r.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copie); });
      return r;
    });
  }));
});

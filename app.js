// ManiTract v2 — une coque d'appli dans une seule page : barre haute, tiroir, recherche instantanée,
// filtre par département gardé sur le téléphone, notes locales. Rien ne sort du téléphone.
(function () {
  "use strict";
  var CLE_NOTES = "manitract.notes";
  var CLE_DEPARTEMENT = "manitract.departement";
  var MAX_RESULTATS = 30;
  var donnees = null;
  var contributions = [];       // objets {numero, titre, rubrique, soutiens, departement, url, normalise}
  var departement = "";         // le libellé choisi (« Doubs (25) »), ou vide pour tous
  var locales = {};             // slug de rubrique → contributions du département choisi
  var vue = document.getElementById("vue");
  var resultats = document.getElementById("resultats");
  var champ = document.getElementById("recherche");
  var pastille = document.getElementById("pastille");
  var tiroir = document.getElementById("tiroir");
  var voile = document.getElementById("voile");
  var boutonMenu = document.getElementById("menu");
  var routeCourante = "accueil";
  var ancreCourante = "";

  // ---- partager l'écran ouvert (Didier, 5 décembre 2026, 1 h 46 : la fonction rêvée de la nuit, « social mail ? »,
  // puis « good one ») : le menu du téléphone (WhatsApp, Gmail, Facebook, X, SMS) avec le lien exact de l'écran, pour
  // que celui qui reçoit arrive là où l'on était. Aucun serveur, rien de gardé. Sur un écran qui suit le département
  // choisi sur ce téléphone (« 2019 et 2026 », la carte), le département affiché entre dans le lien : sinon celui qui
  // reçoit verrait le sien, pas celui qu'on lui montre.
  function lienDeLEcran() {
    var ancre = ancreCourante;
    var chemin = ancre.split("?")[0];
    var parametres = new URLSearchParams(ancre.split("?")[1] || "");
    var choix = { "2019-et-2026": "page-2019-dep", "carte": "carte-dep" }[chemin];
    var liste = choix && document.getElementById(choix);
    if (liste && liste.value && !parametres.get("dep")) parametres.set("dep", liste.value);
    var requete = parametres.toString();
    var base = location.href.split("#")[0];
    return chemin || requete ? base + "#/" + chemin + (requete ? "?" + requete : "") : base;
  }
  function titreDeLEcran() {
    var titre = document.querySelector("#vue h1, #vue h2");
    var nom = (donnees && donnees.titre) || document.title;
    return titre && titre.textContent.trim() ? titre.textContent.trim() + " — " + nom : nom;
  }
  document.getElementById("partager-ecran").addEventListener("click", function () {
    var lien = lienDeLEcran();
    var titre = titreDeLEcran();
    if (navigator.share) {
      // Sans « text » : le 5 décembre 2026 à 1 h 58, sur le Redmi, le menu montrait deux fois le titre et pas le lien
      // (capture de Didier) ; avec le titre et l'adresse seuls, l'aperçu dit où mène le partage.
      navigator.share({ title: titre, url: lien }).catch(function () { /* partage annulé : rien à faire */ });
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(titre + "\n" + lien).then(function () { alert("Lien copié : collez-le où vous voulez."); },
        function () { window.prompt("Copiez ce lien :", lien); });
    } else {
      window.prompt("Copiez ce lien :", lien);
    }
  });

  // ---- petits outils
  function echapper(texte) {
    return String(texte).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function normaliser(texte) {
    return String(texte).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  function nombre(n) { return Number(n).toLocaleString("fr-FR"); }
  function dateFr(iso) { var p = iso.slice(0, 10).split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
  function nomCourt(libelle) { return libelle.replace(/\s*\([^)]*\)$/, ""); }
  function lireStockage(cle, defaut) {
    try { var v = localStorage.getItem(cle); return v === null ? defaut : v; } catch (e) { return defaut; }
  }
  function ecrireStockage(cle, valeur) {
    try { if (valeur === "" || valeur === null) localStorage.removeItem(cle); else localStorage.setItem(cle, valeur); return true; } catch (e) { return false; }
  }
  function rubriqueParSlug(slug) {
    for (var i = 0; i < donnees.rubriques.length; i++) if (donnees.rubriques[i].slug === slug) return donnees.rubriques[i];
    return null;
  }
  function programmeDe(r) {
    // les éléments du programme en face d'une rubrique : publiés d'abord, puis ceux en rédaction
    var i = donnees.rubriques.indexOf(r), publies = [], a_venir = [];
    if (!donnees.programme) return { publies: publies, a_venir: a_venir };
    donnees.programme.elements.forEach(function (e) {
      if (e.rubriques.indexOf(i) < 0) return;
      (e.publie ? publies : a_venir).push(e);
    });
    return { publies: publies, a_venir: a_venir };
  }
  function nomRayon(e) { return e.rayon === "livre" ? "Livre" : "Proposition"; }
  function etiquetteEtat(e) {
    return '<span class="etiquette' + (e.publie ? ' publie' : '') + '">' + (e.publie ? (e.date ? 'publié le ' + dateFr(e.date) : 'publié') : echapper(e.etat || 'à venir')) + '</span>';
  }
  function etiquettesRubriques(e) {
    if (!e.rubriques.length) return '';
    return '<span class="etiquettes">' + e.rubriques.map(function (i) {
      var r = donnees.rubriques[i];
      return '<a class="etiquette" href="#/rubrique/' + r.slug + '">' + echapper(r.nom) + '</a>';
    }).join("") + '</span>';
  }
  function elementProgramme(e, avecRubriques) {
    var html = '<article class="programme-element"><div class="meta">' + nomRayon(e) + (e.numero ? ' ' + e.numero : '') + ' · ' + etiquetteEtat(e) + '</div>';
    html += '<h3>' + (e.url ? '<a href="' + e.url + '" rel="noopener" target="_blank">' + echapper(e.titre_long || e.titre) + ' ↗</a>' : echapper(e.titre)) + '</h3>';
    if (e.points && e.points.length) html += '<ul class="points">' + e.points.map(function (t) { return '<li>' + echapper(t) + '</li>'; }).join("") + '</ul>';
    if (e.doleances && e.doleances.length) {
      html += '<p class="meta">Répond à la doléance ' + e.doleances.map(function (d) { return '<a href="' + d.url + '" rel="noopener" target="_blank">n° ' + d.numero + '</a>'; }).join(", ") + ' du cahier.</p>';
    }
    if (avecRubriques) html += etiquettesRubriques(e);
    return html + '</article>';
  }
  function blocProgramme(r) {
    if (!donnees.programme) return '';
    var p = programmeDe(r), html = '<section class="carte"><h2 style="margin-top:0">Le programme en face</h2>';
    if (p.publies.length) html += p.publies.map(function (e) { return elementProgramme(e, false); }).join("");
    if (p.a_venir.length) {
      html += '<p class="meta' + (p.publies.length ? '' : ' vide') + '" style="margin-top:' + (p.publies.length ? '0.8rem' : '0') + '">' +
        p.a_venir.map(function (e) { return 'Le livre « ' + echapper(e.titre) + ' » est ' + echapper(e.etat || 'à venir') + ' sur npolony.fr.'; }).join(" ") + '</p>';
    }
    if (!p.publies.length && !p.a_venir.length) {
      html += '<p class="sourdine vide">Rien encore dans le programme publié sur cette rubrique (relevé du ' + dateFr(donnees.programme.date_releve) + '). <a href="#/programme">Voir le programme</a></p>';
    }
    return html + '</section>';
  }
  // ---- le condensé : les propositions par fréquence et les désaccords (Outils/cahier_frequences.py), rubrique par rubrique
  function pourcent(x) { return String(x).replace(".", ",") + "\u00a0%"; }
  function temoinHtml(t) {
    return '<p class="temoin"><a href="' + t.lien + '" rel="noopener" target="_blank">n° ' + t.numero + '</a> « ' + echapper(t.mesure) + ' »' +
      (t.lieu ? ' <span class="meta" style="display:inline">· ' + echapper(nomCourt(t.lieu)) + '</span>' : '') +
      (t.extrait ? '<span class="extrait">' + echapper(t.extrait) + '</span>' : '') + '</p>';
  }
  function familleHtml(f) {
    return '<article class="famille"><h3><span class="rang">' + f.rang + '.</span>' + echapper(f.nom) + '</h3>' +
      '<p class="meta">' + nombre(f.nombre) + ' contributions · ' + pourcent(f.part_des_propositions) + ' des propositions, ' + pourcent(f.part_des_contributions) + ' de la rubrique · ' +
      nombre(f.soutiens) + ' soutiens · ' + f.departements_distincts + ' départements</p>' +
      (f.temoins || []).map(temoinHtml).join("") + '</article>';
  }
  function campHtml(c, lettre) {
    return '<div class="camp"><p class="meta" style="margin:0">Camp ' + lettre + ' · <span class="chiffre-camp">' + nombre(c.nombre) + '</span> contributions, ' + nombre(c.soutiens) + ' soutiens</p>' +
      '<p class="position">' + echapper(c.position) + '</p>' + (c.temoin ? temoinHtml(c.temoin) : '') + '</div>';
  }
  function desaccordHtml(d) {
    return '<article class="desaccord"><h3>' + echapper(d.sujet) + '</h3><div class="camps">' + campHtml(d.camp_a, "A") + campHtml(d.camp_b, "B") + '</div>' +
      (d.note ? '<p class="meta">' + echapper(d.note) + '</p>' : '') + '</article>';
  }
  // ---- les solutions les plus probables (Outils/cahier_precedents.py) : par précédent réel, puis par convergence
  var PALIERS = {
    applique: ["Déjà appliquées ailleurs, résultats documentés", "Elles ont fait leurs preuves quelque part ; reste à voir si elles marcheraient ici."],
    discute: ["Essayées, résultats discutés", "Elles ont existé ; ce qu’elles ont donné se discute, et le dire évite de promettre trop."],
    aucun: ["Séduisantes, jamais essayées", "Pas de précédent connu : à essayer en petit avant de les promettre en grand."]
  };
  function probableHtml(f) {
    return '<article class="probable"><h4>' + echapper(f.nom) + '</h4>' +
      (f.ou ? '<p class="precedent"><strong>Où :</strong> ' + echapper(f.ou) + '</p>' : '') +
      '<p class="precedent">' + echapper(f.resultat) + '</p>' +
      '<p class="meta" style="margin:0.15rem 0 0">' + nombre(f.nombre) + ' contributions · ' + f.departements_distincts + ' départements · ' + nombre(f.soutiens) + ' soutiens' +
      (f.temoin ? ' · <a href="' + f.temoin.lien + '" rel="noopener" target="_blank">n° ' + f.temoin.numero + '</a>' : '') + '</p></article>';
  }
  function blocProbables(r) {
    var p = r.probables;
    if (!p) return '';
    var html = '<section class="carte" id="probables"><h2 style="margin-top:0">Les solutions les plus probables</h2>' +
      '<p class="sourdine">Les mêmes familles que le condensé, rangées d’abord par ce qu’elles ont donné ailleurs, puis par le nombre de contributions et de départements qui les proposent chacun de leur côté.</p>';
    Object.keys(PALIERS).forEach(function (cle) {
      var liste = p.familles.filter(function (f) { return f.palier === cle; });
      if (!liste.length) return;
      html += '<p class="palier">' + PALIERS[cle][0] + '<span class="sous">' + PALIERS[cle][1] + '</span></p>' + liste.map(probableHtml).join("");
    });
    var sujets = p.familles.filter(function (f) { return f.palier === "sujet"; });
    if (sujets.length) html += '<p class="meta" style="margin-top:0.8rem">Des sujets plus que des mesures, sans précédent à juger : ' + sujets.map(function (f) { return echapper(f.nom); }).join(" ; ") + '.</p>';
    return html + '<p class="sourdine petit" style="margin-bottom:0">' + echapper(donnees.methode_probables) + ' Calculé le ' + dateFr(p.quand) + '.</p></section>';
  }
  function blocAntenne(r) {
    if (!r.theme_antenne) return '';
    return '<p class="antenne">Ce sujet fait ' + pourcent(Math.round(1000 * r.nombre / donnees.total) / 10) + ' des contributions du cahier. Combien pèse « ' + echapper(r.theme_antenne) +
      ' » à l’antenne de CNews, BFM, Europe 1 et franceinfo : <a href="' + donnees.url_chaines + '" rel="noopener" target="_blank">Ce que disent les chaînes</a>, une mesure de Mani & Cie, bureau d’études indépendant de tout parti.</p>';
  }
  function blocCondense(r) {
    var c = r.condense, html = '<section class="carte" id="condense"><h2 style="margin-top:0">Le condensé</h2>';
    if (!c) return html + '<p class="sourdine vide">Les propositions par fréquence et les désaccords de cette rubrique sont en cours de calcul. <a href="#/condense">Voir le condensé</a></p></section>';
    var k = c.compte;
    html += '<p class="sourdine">' + nombre(k.contributions) + ' contributions lues : ' + nombre(k.avec_une_mesure) + ' proposent une mesure, ' + nombre(k.sans_mesure) + ' sont un constat sans mesure ; ' +
      nombre(k.mesures_distinctes) + ' mesures distinctes rangées en ' + k.familles + ' familles, les ' + c.familles.length + ' premières ci-dessous. Calculé le ' + dateFr(c.quand) + '.' +
      (c.petite ? ' Peu de contributions : les fréquences sont fragiles.' : '') + '</p>';
    html += '<h3 class="groupe-titre" style="margin-top:0.4rem">Les propositions, par fréquence</h3>' + c.familles.map(familleHtml).join("");
    if (c.desaccords.length) html += '<h3 class="groupe-titre">Les désaccords</h3>' + c.desaccords.map(desaccordHtml).join("");
    if (c.note) html += '<p class="meta">' + echapper(c.note) + '</p>';
    html += blocAntenne(r);
    html += '<p class="sourdine petit" style="margin-bottom:0">Une contribution qui propose deux mesures compte dans deux familles ; les soutiens éclairent le classement, ils ne le font pas. ' + echapper(c.methode) + '</p></section>';
    return html;
  }
  // Le programme chiffré : la page bilan-etract.md, calculée par bilan_economique.py, convertie au build.
  function afficherBilan() {
    var b = donnees.bilan;
    if (!b) { vue.innerHTML = '<h1>Le programme chiffré</h1><p class="sourdine">Cette page n’était pas calculée lors de cette construction.</p>' + pied(); return; }
    vue.innerHTML = '<h1>' + echapper(b.titre) + '</h1><div class="carte synthese page-longue">' + b.html + '</div>' +
      '<p class="sourdine petit">Page calculée' + (b.quand ? ' le ' + dateFr(b.quand) : '') + ' ; ordres de grandeur, à relire quand le programme complet sera publié.</p>' + pied();
  }

  function afficherCondense() {
    var faites = donnees.rubriques.filter(function (r) { return r.condense; });
    var html = '<h1>Le condensé du cahier</h1>' +
      '<p class="sourdine">Pour chaque rubrique, les mesures que proposent les contributions, rangées en familles par fréquence, et les désaccords camp contre camp. ' +
      faites.length + ' rubriques sur ' + donnees.rubriques.length + ' sont calculées' + (faites.length < donnees.rubriques.length ? ', les autres sont en cours de calcul' : '') +
      '. Toucher une rubrique ouvre son condensé entier, témoins liés au cahier.</p>';
    html += donnees.rubriques.map(function (r) {
      var c = r.condense;
      var corps = c ? '<ol class="points" style="margin-top:0.3rem">' + c.familles.slice(0, 3).map(function (f) {
            return '<li>' + echapper(f.nom) + ' <span class="meta" style="display:inline">· ' + nombre(f.nombre) + ' contributions, ' + pourcent(f.part_des_propositions) + '</span></li>'; }).join("") + '</ol>' +
          (function () { var p = r.probables && r.probables.familles[0];
            return p && p.palier === "applique" ? '<p class="meta" style="margin:0.2rem 0">La plus probable : ' + echapper(p.nom) + ' (déjà appliquée : ' + echapper(p.ou) + ')</p>' : ''; })() +
          '<p class="meta" style="margin:0">' + c.compte.familles + ' familles, ' + c.desaccords.length + ' désaccord' + (c.desaccords.length > 1 ? 's' : '') + ' · calculé le ' + dateFr(c.quand) + '</p>'
        : '<p class="sourdine vide">En cours de calcul.</p>';
      return '<section class="carte"><h2 style="margin:0 0 0.2rem;font-size:1.15rem"><a href="#/rubrique/' + r.slug + '">' + echapper(r.nom) + '</a></h2>' + corps + '</section>';
    }).join("");
    html += (faites.length ? '<p class="sourdine petit">' + echapper(faites[0].condense.methode) + '</p>' : '') + pied();
    vue.innerHTML = html;
  }
  function pied() {
    return '<footer class="pied">' +
      '<p>Source : le cahier de doléances, <a href="' + donnees.url_cahier + '" rel="noopener" target="_blank">npolony.fr</a>, relevé le ' + dateFr(donnees.date_donnees) + '.</p>' +
      '<p>Page construite le ' + dateFr(donnees.date_construction) + '. Lu et compté par programme, chaque chiffre renvoie à sa contribution.</p>' +
      '<p><a href="#/a-propos">À propos</a> · <a href="' + donnees.url_don + '" rel="noopener" target="_blank">Soutenir la campagne</a></p>' +
      '</footer>';
  }

  // ---- le département choisi
  function estLocale(c) { return departement !== "" && c.departement.libelle === departement; }
  function recalculerLocales() {
    locales = {};
    if (!departement) return;
    contributions.forEach(function (c) {
      if (c.departement.libelle === departement) (locales[c.rubrique.slug] = locales[c.rubrique.slug] || []).push(c);
    });
  }
  function totalLocal() {
    var total = 0;
    Object.keys(locales).forEach(function (slug) { total += locales[slug].length; });
    return total;
  }
  function choisirDepartement(libelle) {
    departement = libelle || "";
    ecrireStockage(CLE_DEPARTEMENT, departement);
    recalculerLocales();
    rendrePastille();
  }
  function rendrePastille() {
    if (departement) { pastille.textContent = nomCourt(departement); pastille.hidden = false; }
    else pastille.hidden = true;
  }
  function ligneContribution(c, avecRubrique) {
    return '<li class="contribution"><a href="' + c.url + '" rel="noopener" target="_blank">' + echapper(c.titre) + '</a>' +
      '<div class="meta">n° ' + c.numero + (avecRubrique ? ' · ' + echapper(c.rubrique.nom) : '') +
      ' · ' + nombre(c.soutiens) + ' « je vis ça aussi »' +
      (estLocale(c) ? ' · <span class="pastille-locale">' + echapper(nomCourt(departement)) + '</span>' : '') +
      '</div></li>';
  }

  // ---- la recherche, toujours visible
  var indexSyntheses = null;
  function construireIndexSyntheses() {
    if (indexSyntheses) return indexSyntheses;
    var boite = document.createElement("div");
    indexSyntheses = donnees.rubriques.map(function (r) {
      boite.innerHTML = r.html;
      var texte = boite.textContent.replace(/\s+/g, " ");
      if (r.condense) texte += " " + r.condense.familles.map(function (f) { return f.nom + " " + f.temoins.map(function (t) { return t.mesure; }).join(" "); }).join(" ") +
        " " + r.condense.desaccords.map(function (d) { return d.sujet + " " + d.camp_a.position + " " + d.camp_b.position; }).join(" ");
      return { texte: texte, normalise: normaliser(texte) };
    });
    return indexSyntheses;
  }
  function extrait(entree, mots) {
    var position = -1, longueur = 0;
    for (var i = 0; i < mots.length; i++) {
      var p = entree.normalise.indexOf(mots[i]);
      if (p >= 0 && (position < 0 || p < position)) { position = p; longueur = mots[i].length; }
    }
    if (position < 0) return "";
    // le texte normalisé a la même longueur que l'original (NFD puis retrait des accents) : les positions coïncident
    var debut = Math.max(0, position - 60), fin = Math.min(entree.texte.length, position + longueur + 90);
    var morceau = entree.texte.slice(debut, fin);
    var avant = echapper(morceau.slice(0, position - debut));
    var mot = echapper(morceau.slice(position - debut, position - debut + longueur));
    var apres = echapper(morceau.slice(position - debut + longueur));
    return (debut > 0 ? "… " : "") + avant + "<mark>" + mot + "</mark>" + apres + (fin < entree.texte.length ? " …" : "");
  }
  function rendreRecherche() {
    var requete = normaliser(champ.value.trim());
    if (!requete) { resultats.hidden = true; vue.hidden = false; return; }
    var mots = requete.split(/\s+/);
    var index = construireIndexSyntheses();
    var rubriques = [];
    donnees.rubriques.forEach(function (r, i) {
      var entree = index[i];
      var nomNormalise = normaliser(r.nom);
      var toutes = mots.every(function (m) { return nomNormalise.indexOf(m) >= 0 || entree.normalise.indexOf(m) >= 0; });
      if (toutes) rubriques.push({ r: r, extrait: nomNormalise.indexOf(mots[0]) >= 0 ? "" : extrait(entree, mots) });
    });
    var trouvees = [];
    for (var j = 0; j < contributions.length; j++) {
      var c = contributions[j];
      if (c.normalise === null) c.normalise = normaliser(c.titre);
      var ok = true;
      for (var k = 0; k < mots.length; k++) if (c.normalise.indexOf(mots[k]) < 0) { ok = false; break; }
      if (ok) trouvees.push(c);
    }
    var total = trouvees.length;
    if (departement) trouvees.sort(function (a, b) { return (estLocale(b) ? 1 : 0) - (estLocale(a) ? 1 : 0); });
    trouvees = trouvees.slice(0, MAX_RESULTATS);

    var html = '<p class="sourdine petit">Résultats pour « ' + echapper(champ.value.trim()) + ' »' + (departement ? ', celles du département choisi d’abord' : '') + '.</p>';
    html += '<h2 class="groupe-titre">Rubriques · ' + rubriques.length + '</h2>';
    html += rubriques.length ? '<ul class="cartes">' + rubriques.map(function (x) { return carteRubrique(x.r, x.extrait); }).join("") + '</ul>'
      : '<p class="sourdine">Aucune rubrique ne contient ces mots.</p>';
    html += '<h2 class="groupe-titre">Contributions · ' + nombre(total) + (total > MAX_RESULTATS ? ' (les ' + MAX_RESULTATS + ' premières)' : '') + '</h2>';
    html += trouvees.length ? '<ul class="liste-contributions carte">' + trouvees.map(function (c) { return ligneContribution(c, true); }).join("") + '</ul>'
      : '<p class="sourdine">Aucun titre de contribution ne contient ces mots. Les titres sont la première ligne de chaque dépôt ; le texte entier se lit sur npolony.fr.</p>';
    var condenses = [];
    donnees.rubriques.forEach(function (r) {
      if (!r.condense) return;
      r.condense.familles.forEach(function (f) {
        var texte = normaliser(f.nom + " " + f.temoins.map(function (t) { return t.mesure; }).join(" "));
        if (mots.every(function (m) { return texte.indexOf(m) >= 0; })) condenses.push({ r: r, f: f });
      });
      r.condense.desaccords.forEach(function (d) {
        var texte = normaliser(d.sujet + " " + d.camp_a.position + " " + d.camp_b.position);
        if (mots.every(function (m) { return texte.indexOf(m) >= 0; })) condenses.push({ r: r, d: d });
      });
    });
    if (condenses.length) {
      html += '<h2 class="groupe-titre">Condensé · ' + condenses.length + '</h2><ul class="liste-contributions carte">' + condenses.slice(0, 30).map(function (x) {
        return '<li class="contribution"><a href="#/rubrique/' + x.r.slug + '">' + echapper(x.f ? x.f.nom : x.d.sujet) + '</a><div class="meta">' + echapper(x.r.nom) + ' · ' +
          (x.f ? nombre(x.f.nombre) + ' contributions, ' + pourcent(x.f.part_des_propositions) + ' des propositions' : 'désaccord : ' + echapper(x.d.camp_a.position) + ' / ' + echapper(x.d.camp_b.position)) + '</div></li>';
      }).join("") + '</ul>';
    }
    if (donnees.programme) {
      var elements = donnees.programme.elements.filter(function (e) {
        var texte = normaliser([e.titre, e.titre_long || "", (e.points || []).join(" ")].join(" "));
        return mots.every(function (m) { return texte.indexOf(m) >= 0; });
      });
      if (elements.length) {
        html += '<h2 class="groupe-titre">Programme · ' + elements.length + '</h2><div class="carte">' + elements.map(function (e) { return elementProgramme(e, true); }).join("") + '</div>';
      }
    }
    resultats.innerHTML = html;
    if (resultats.hidden) window.scrollTo(0, 0);   // sinon les résultats s'ouvrent à la hauteur où l'écran précédent était défilé
    vue.hidden = true;
    resultats.hidden = false;
  }
  function effacerRecherche() {
    if (champ.value) { champ.value = ""; }
    resultats.hidden = true;
    vue.hidden = false;
  }
  champ.addEventListener("input", rendreRecherche);
  champ.addEventListener("keydown", function (e) { if (e.key === "Escape") { effacerRecherche(); champ.blur(); } });
  champ.addEventListener("focus", function () { if (champ.value.trim()) rendreRecherche(); });

  // ---- le tiroir
  function ouvrirTiroir(ouvert) {
    tiroir.hidden = !ouvert;
    voile.hidden = !ouvert;
    boutonMenu.setAttribute("aria-expanded", ouvert ? "true" : "false");
    if (ouvert) { rendreInstallation(); tiroir.querySelector("a").focus(); } else boutonMenu.focus();
  }
  boutonMenu.addEventListener("click", function () { ouvrirTiroir(tiroir.hidden); });
  voile.addEventListener("click", function () { ouvrirTiroir(false); });
  tiroir.addEventListener("click", function (e) { if (e.target.closest("a")) ouvrirTiroir(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !tiroir.hidden) ouvrirTiroir(false); });

  // ---- installer sur l'écran d'accueil
  var invitationInstallation = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); invitationInstallation = e; rendreInstallation(); });
  function rendreInstallation() {
    var zone = document.getElementById("installer");
    var installee = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
    if (installee) { zone.innerHTML = '<p class="petit sourdine">Installée sur l’écran d’accueil de ce téléphone.</p>'; return; }
    if (invitationInstallation) {
      zone.innerHTML = '<button class="bouton" id="bouton-installer" type="button">Installer sur l’écran d’accueil</button>';
      document.getElementById("bouton-installer").addEventListener("click", function () {
        var invitation = invitationInstallation;
        invitationInstallation = null;
        invitation.prompt();
        invitation.userChoice.then(function () { rendreInstallation(); });
      });
      return;
    }
    zone.innerHTML = '<p class="petit"><strong>Installer sur l’écran d’accueil</strong><br><span class="sourdine">Menu ⋮ du navigateur (bouton Partager sur iPhone), puis « Ajouter à l’écran d’accueil ». La page marche ensuite sans réseau.</span></p>';
  }

  // ---- l'accueil
  function carteRubrique(r, texteExtrait) {
    var loc = departement ? (locales[r.slug] || []).length : 0;
    var enFace = programmeDe(r).publies.length;
    return '<li><a class="carte-lien" href="#/rubrique/' + r.slug + '"><span>' + echapper(r.nom) +
      (texteExtrait ? '<span class="extrait">' + texteExtrait + '</span>' : '') + '</span>' +
      '<span class="chiffres"><span class="chiffre">' + nombre(r.nombre) + '</span>' +
      (departement ? '<span class="local">' + echapper(nomCourt(departement)) + ' : ' + loc + '</span>' : '') +
      (enFace ? '<span class="etiquette publie">programme</span>' : '') +
      '</span></a></li>';
  }
  function afficherAccueil() {
    var html = '<h1>Ce que dit le cahier</h1>' +
      '<p class="sourdine">' + donnees.rubriques.length + ' rubriques, ' + nombre(donnees.total) + ' contributions lues au ' + dateFr(donnees.date_donnees) +
      (departement ? ', dont <strong>' + nombre(totalLocal()) + '</strong> du département choisi, ' + echapper(departement) : '') + '.</p>';
    if (!departement) {
      html += '<a class="carte-lien carte-accent" href="#/departement" style="margin-bottom:1rem"><span>Choisir mon département<span class="sous">Pour voir, dans chaque rubrique, ce qui vient de chez vous.</span></span><span class="chiffre">›</span></a>';
    }
    if (donnees.carte_france) {
      // Didier, 9 déc. 2026, 14 h 35 : « une carte dynamique à l'accueil serait bien aussi » ; calculée par Outils/carte_france.py
      html += '<details class="carte repli" open><summary>« 2019 et 2026 », département par département</summary>' +
        '<p class="sourdine">Touchez votre département pour ouvrir sa page.</p>' + donnees.carte_france +
        '<p class="sourdine" style="margin:.5rem 0 0">' + echapper(donnees.carte_france_note) + '</p></details>';
    }
    html += '<ul class="cartes">' + donnees.rubriques.map(function (r) { return carteRubrique(r, ""); }).join("") + '</ul>';
    html += '<details class="carte repli" open><summary>Les ' + donnees.rubriques.length + ' rubriques en un regard</summary>' + donnees.graphique_rubriques + '</details>';
    html += pied();
    vue.innerHTML = html;
  }

  // ---- une rubrique
  function afficherRubrique(slug) {
    var r = rubriqueParSlug(slug);
    if (!r) { vue.innerHTML = '<h1>Rubrique inconnue</h1><p><a href="#/">Retour au cahier</a></p>'; return; }
    var sectionLocale = "";
    if (departement) {
      var loc = locales[r.slug] || [];
      sectionLocale = '<section class="carte"><h2 style="margin-top:0">Dans le département · ' + echapper(departement) + '</h2>' +
        (loc.length ? '<ul class="liste-contributions">' + loc.map(function (c) { return ligneContribution(c, false); }).join("") + '</ul>'
          : '<p class="sourdine" style="margin:0">Aucune contribution de ce département dans cette rubrique au ' + dateFr(donnees.date_donnees) + '. <a href="#/departement">Changer de département</a></p>') +
        '</section>';
    } else {
      sectionLocale = '<a class="carte-lien carte-accent" href="#/departement" style="margin-bottom:1rem"><span>Choisir mon département<span class="sous">pour voir d’abord les contributions de chez vous</span></span><span class="chiffre">›</span></a>';
    }
    vue.innerHTML = '<p class="petit"><a class="retour" href="#/">← Le cahier</a></p>' +
      '<h1>' + echapper(r.nom) + '</h1>' +
      '<p class="sourdine">' + nombre(r.nombre) + ' contributions, ' + nombre(r.soutiens) + ' « je vis ça aussi ». ' +
      '<a href="#condense" id="vers-condense">Condensé ↓</a> · <a href="#chiffres" id="vers-chiffres">En chiffres ↓</a> · <a href="' + r.url_site + '" rel="noopener" target="_blank">Sur npolony.fr ↗</a></p>' +
      sectionLocale +
      blocProgramme(r) +
      blocProbables(r) +
      blocCondense(r) +
      '<h2>Ce que dit le cahier</h2>' +
      '<div class="synthese">' + r.html + '</div>' +
      '<h2 id="chiffres">En chiffres</h2>' +
      '<div class="carte"><h3>Les contributions les plus soutenues</h3>' + r.graphique_soutiens + '</div>' +
      '<div class="carte"><h3>Les départements qui en parlent le plus</h3>' + r.graphique_departements + '</div>' +
      // Le bouton « déposer » (ce-qui-attend-Didier.md, point 8 ; Didier, 9 déc. 2026 : « 2 ») : il ouvre la rubrique
      // sur le cahier officiel, où « Je signale un problème » demande une inscription (relevé le 9 déc. 2026, 14 h 30 :
      // le formulaire n'accepte pas de texte passé dans le lien). Rien ne passe par l'appli ni par le comité.
      '<div class="carte"><h3>À vous</h3><p>Ce sujet vous concerne ? Déposez votre doléance dans le cahier officiel, de votre main. npolony.fr demande une inscription.</p>' +
      '<div class="boutons" style="margin-bottom:0"><a class="bouton" href="' + r.url_site + '" rel="noopener" target="_blank">Déposer ma doléance ↗</a></div></div>' +
      '<div class="boutons"><a class="bouton secondaire" href="#/noter?rubrique=' + encodeURIComponent(r.nom) + '">Noter une parole sur ce sujet</a></div>' +
      pied();
    var lien = document.getElementById("vers-chiffres");
    lien.addEventListener("click", function (e) { e.preventDefault(); document.getElementById("chiffres").scrollIntoView({ behavior: "smooth", block: "start" }); });
    document.getElementById("vers-condense").addEventListener("click", function (e) { e.preventDefault(); document.getElementById("condense").scrollIntoView({ behavior: "smooth", block: "start" }); });
  }

  // ---- mon département
  function afficherDepartement() {
    vue.innerHTML = '<h1>Mon département</h1>' +
      '<p class="sourdine">Choisissez-le une fois : la page le garde sur ce téléphone et montre, pour chaque rubrique, ce qui vient de chez vous.</p>' +
      '<input class="champ" id="filtre-departement" type="search" placeholder="Nom ou numéro du département…" aria-label="Chercher un département" autocomplete="off">' +
      '<ul class="cartes" id="liste-departements"></ul>' + pied();
    var filtre = document.getElementById("filtre-departement");
    var liste = document.getElementById("liste-departements");
    function rendre() {
      var requete = normaliser(filtre.value.trim());
      var lignes = [];
      if (!requete) {
        lignes.push('<li><button class="carte-lien' + (departement ? '' : ' choisi') + '" type="button" data-libelle=""><span>Tous les départements<span class="sous">aucun filtre</span></span><span class="chiffre">' + nombre(donnees.total) + '</span></button></li>');
      }
      donnees.departements.forEach(function (d) {
        if (requete && normaliser(d.libelle).indexOf(requete) < 0) return;
        lignes.push('<li><button class="carte-lien' + (d.libelle === departement ? ' choisi' : '') + '" type="button" data-libelle="' + echapper(d.libelle) + '">' +
          '<span>' + echapper(d.nom) + '<span class="sous">' + echapper(d.code ? d.code : '') + (d.libelle === departement ? ' · choisi' : '') + '</span></span>' +
          '<span class="chiffre">' + nombre(d.nombre) + '</span></button></li>');
      });
      liste.innerHTML = lignes.length ? lignes.join("") : '<li class="sourdine">Aucun département ne correspond.</li>';
    }
    filtre.addEventListener("input", rendre);
    liste.addEventListener("click", function (e) {
      var bouton = e.target.closest("button[data-libelle]");
      if (!bouton) return;
      choisirDepartement(bouton.getAttribute("data-libelle"));
      location.hash = "#/";
    });
    rendre();
  }

  // ---- déposer
  function afficherDeposer() {
    vue.innerHTML = '<h1>Déposer une doléance</h1>' +
      '<p>Le cahier est ouvert à tous sur npolony.fr : un problème, des solutions, et « je vis ça aussi ».</p>' +
      '<div class="carte"><p style="margin:0 0 .5rem">Faites lire ce code avec l’appareil photo du téléphone, ou tapez l’adresse.</p>' +
      '<img class="qr" src="qr-depot.svg" alt="Code QR vers ' + echapper(donnees.url_depot) + '" width="400" height="400">' +
      '<p class="url-claire"><a href="' + donnees.url_depot + '" rel="noopener" target="_blank">' + echapper(donnees.url_depot.replace(/^https?:\/\/(www\.)?/, "")) + '</a></p>' +
      '<p class="sourdine petit" style="margin:0">Sur place, le bouton « Je signale un problème » demande une inscription (courriel). Le texte est limité à 2 000 caractères.</p></div>' +
      '<h2>Soutenir</h2>' +
      '<div class="carte"><p>La campagne vit de dons. Ils passent uniquement par son mandataire financier, sur le site officiel ; cette page ne collecte rien.</p>' +
      '<div class="boutons" style="margin-bottom:0"><a class="bouton" href="' + donnees.url_don + '" rel="noopener" target="_blank">Faire un don sur npolony.fr</a></div></div>' +
      pied();
  }

  // ---- noter
  function lireNotes() {
    try { return JSON.parse(localStorage.getItem(CLE_NOTES) || "[]"); } catch (e) { return []; }
  }
  function ecrireNotes(notes) {
    try { localStorage.setItem(CLE_NOTES, JSON.stringify(notes)); return true; } catch (e) { return false; }
  }
  function texteDesNotes(notes) {
    return notes.map(function (n) {
      return "[" + n.rubrique + "] " + dateFr(n.quand) + (n.commune ? " — " + n.commune : "") + "\n" + n.texte;
    }).join("\n\n") + "\n\n— " + notes.length + " note(s), " + donnees.titre + ".";
  }
  function afficherNoter(parametres) {
    var rubriqueChoisie = parametres.get("rubrique") || "";
    var options = donnees.rubriques.slice().sort(function (a, b) { return a.nom.localeCompare(b.nom, "fr"); })
      .map(function (r) { return '<option' + (r.nom === rubriqueChoisie ? ' selected' : '') + '>' + echapper(r.nom) + '</option>'; }).join("");
    vue.innerHTML = '<h1>Noter une parole</h1>' +
      '<p class="avis">Notez seulement avec l’accord de la personne ; rien ne quitte ce téléphone.</p>' +
      '<form class="formulaire carte" id="formulaire">' +
      '<label for="rubrique" style="margin-top:0">Rubrique</label><select id="rubrique" required>' + options + '</select>' +
      '<label for="texte">Ce qui a été dit</label><textarea id="texte" required placeholder="Ses mots, pas les vôtres."></textarea>' +
      '<label for="commune">Commune (facultatif)</label><input id="commune" type="text" autocomplete="off">' +
      '<div class="boutons" style="margin-bottom:0"><button class="bouton" type="submit">Garder la note</button></div>' +
      '</form>' +
      '<h2>Les notes gardées</h2><div id="notes"></div>' + pied();
    var formulaire = document.getElementById("formulaire");
    var conteneur = document.getElementById("notes");

    function rendreNotes() {
      var notes = lireNotes();
      if (!notes.length) { conteneur.innerHTML = '<p class="sourdine">Aucune note pour l’instant.</p>'; return; }
      conteneur.innerHTML = '<div class="boutons"><button class="bouton" id="partager" type="button">Partager les ' + notes.length + ' note(s)</button></div>' +
        '<ul class="notes">' + notes.map(function (n) {
          return '<li><div class="meta">' + echapper(n.rubrique) + ' · ' + dateFr(n.quand) + (n.commune ? ' · ' + echapper(n.commune) : '') + '</div>' +
            '<p>' + echapper(n.texte) + '</p>' +
            '<button class="bouton danger" type="button" data-supprimer="' + n.id + '">Supprimer</button></li>';
        }).join("") + '</ul>';
      document.getElementById("partager").addEventListener("click", function () {
        var texte = texteDesNotes(lireNotes());
        if (navigator.share) {
          navigator.share({ title: donnees.titre, text: texte }).catch(function () { /* partage annulé : rien à faire */ });
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(texte).then(function () { alert("Notes copiées dans le presse-papiers."); });
        } else {
          window.prompt("Copiez ce texte :", texte);
        }
      });
      conteneur.querySelectorAll("[data-supprimer]").forEach(function (bouton) {
        bouton.addEventListener("click", function () {
          if (!confirm("Supprimer cette note ?")) return;
          var id = bouton.getAttribute("data-supprimer");
          ecrireNotes(lireNotes().filter(function (n) { return String(n.id) !== id; }));
          rendreNotes();
        });
      });
    }
    formulaire.addEventListener("submit", function (evenement) {
      evenement.preventDefault();
      var texte = document.getElementById("texte").value.trim();
      if (!texte) return;
      var notes = lireNotes();
      notes.unshift({
        id: Date.now(),
        quand: new Date().toISOString(),
        rubrique: document.getElementById("rubrique").value,
        texte: texte,
        commune: document.getElementById("commune").value.trim()
      });
      if (!ecrireNotes(notes)) { alert("Le téléphone refuse d’enregistrer (stockage plein ou navigation privée)."); return; }
      document.getElementById("texte").value = "";
      rendreNotes();
    });
    rendreNotes();
  }

  // ---- le programme
  // ---- 2019 et 2026 : la page de ManiPhilo/programmes, convertie au build, ses graphiques sous graphes/
  function renvoi20192026() {
    var p = donnees.programmes_2019_2026;
    if (!p) { return ""; }
    return '<div class="carte"><p><a href="#/2019-et-2026"><strong>2019 et 2026</strong></a> : ce qui revient, ce qui a disparu, ce qui est nouveau entre le Grand Débat de 2019 et le cahier de 2026, quatre thèmes, et ce que L’Avenir en commun en dit' +
      (p.quand ? ' (calculé le ' + dateFr(p.quand) + ')' : "") + '.</p></div>';
  }
  // Un sélecteur : la page nationale, ou celle d'un département (pages-2019-2026/<code>.json, chargée à la demande et gardée
  // hors ligne une fois ouverte). Sans choix dans l'adresse, le département choisi sur le téléphone s'il a sa page.
  var pages20192026Chargees = {};
  function afficher20192026(parametres) {
    var p = donnees.programmes_2019_2026, deps = donnees.programmes_2019_2026_departements || [];
    if (!p && !deps.length) {
      vue.innerHTML = '<h1>2019 et 2026</h1><p class="sourdine">Cette page n’était pas calculée lors de cette construction.</p>' + pied();
      return;
    }
    var codeDep = (parametres && parametres.get("dep")) || "";
    if (!codeDep && departement) {
      var choisi = donnees.departements.filter(function (d) { return d.libelle === departement; })[0];
      if (choisi && deps.some(function (d) { return d.code === choisi.code; })) codeDep = choisi.code;
    }
    if (codeDep !== "france" && !deps.some(function (d) { return d.code === codeDep; })) codeDep = p ? "france" : deps[0].code;
    var options = (p ? '<option value="france"' + (codeDep === "france" ? ' selected' : '') + '>France (page nationale)</option>' : "") +
      deps.map(function (d) { return '<option value="' + d.code + '"' + (d.code === codeDep ? ' selected' : '') + '>' + echapper(d.nom) + ' (' + d.code + ')</option>'; }).join("");
    var note = '<p class="sourdine petit">Page calculée%QUAND% par programme%RELUE% ; les graphiques se font défiler, ou s’ouvrent d’un doigt pour être pincés. Les familles de 2019 et de 2026 sont des pourcentages dans deux corpus différents : échelles séparées.' +
      (deps.length ? ' ' + deps.length + (deps.length > 1 ? ' départements ont leur' : ' département a sa') + ' page à cette construction ; les autres arrivent au fil des nuits de calcul.' : '') + '</p>';
    vue.innerHTML = (deps.length ? '<label for="page-2019-dep">Département</label><select id="page-2019-dep" class="champ">' + options + '</select>' : '') +
      '<div id="page-2019"><p class="chargement">Chargement de la page…</p></div>' + pied();
    if (deps.length) document.getElementById("page-2019-dep").addEventListener("change", function () { location.hash = "#/2019-et-2026?dep=" + encodeURIComponent(this.value); });
    var conteneur = document.getElementById("page-2019");
    function montrer(page) {
      if (document.getElementById("page-2019") !== conteneur) return;
      conteneur.innerHTML = '<h1>' + echapper(page.titre) + '</h1>' +
        '<div class="carte synthese page-longue">' + page.html + '</div>' + note.replace("%QUAND%", page.quand ? ' le ' + dateFr(page.quand) : "").replace("%RELUE%", page === p ? " et relue" : "");
    }
    if (codeDep === "france") { montrer(p); return; }
    var entree = deps.filter(function (d) { return d.code === codeDep; })[0];
    var promesse = pages20192026Chargees[entree.code] ? Promise.resolve(pages20192026Chargees[entree.code])
      : fetch(entree.fichier).then(function (r) { if (!r.ok) throw new Error("réponse " + r.status); return r.json(); }).then(function (x) { pages20192026Chargees[entree.code] = x; return x; });
    promesse.then(montrer).catch(function (erreur) {
      conteneur.innerHTML = '<p class="sourdine">La page n’a pas pu être chargée (' + echapper(erreur.message) + '). Hors ligne, seules les pages déjà ouvertes une fois sont disponibles.</p>';
    });
  }

  function afficherProgramme() {
    if (!donnees.programme) {
      vue.innerHTML = '<h1>Le programme</h1><p class="sourdine">Le programme n’a pas été relevé lors de cette construction.</p>' + renvoi20192026() + pied();
      return;
    }
    var p = donnees.programme;
    var livres = p.elements.filter(function (e) { return e.rayon === "livre"; });
    var propositions = p.elements.filter(function (e) { return e.rayon !== "livre"; });
    var html = '<h1>Le programme en face du cahier</h1>' +
      '<p class="sourdine">Le projet « Nous sommes la France » s’écrit livre par livre sur <a href="' + p.url + '" rel="noopener" target="_blank">npolony.fr</a> : ' +
      p.livres_publies + ' livres publiés sur ' + p.livres + ', ' + p.propositions_publiees + ' propositions, relevés le ' + dateFr(p.date_releve) + '. ' +
      'Chaque élément est rangé en face des rubriques du cahier dont il parle ; toucher une rubrique ouvre le cahier.</p>' +
      renvoi20192026() +
      '<h2 class="groupe-titre">Les livres · ' + livres.length + '</h2><div class="carte">' + livres.map(function (e) { return elementProgramme(e, true); }).join("") + '</div>' +
      '<h2 class="groupe-titre">Les propositions · ' + propositions.length + '</h2><div class="carte">' + propositions.map(function (e) { return elementProgramme(e, true); }).join("") + '</div>' +
      '<p class="sourdine petit">Le rapprochement est calculé : par la doléance que la page cite quand il y en a une, sinon par le nom du livre ou le vocabulaire commun avec le cahier.</p>' +
      pied();
    vue.innerHTML = html;
  }

  // ---- à propos
  // ---- la carte des maires : un département à la fois, données publiques (parrainages 2017 et 2022, répertoire des élus),
  //      calculées par ManiPhilo/parrainages ; aucun nom de personne, ni état du contact. Chargée à la demande.
  var cartesChargees = {};
  function afficherCarte(parametres) {
    var cartes = donnees.cartes || [];
    var entete = '<p class="petit"><a class="retour" href="#/">← Le cahier</a></p><h1>La carte des maires</h1>';
    if (!cartes.length) {
      vue.innerHTML = entete + '<p class="sourdine">Aucune carte n’a encore été calculée.</p>' + pied();
      return;
    }
    var codeDep = parametres.get("dep") || "";
    if (!codeDep && departement) {
      var choisi = donnees.departements.filter(function (d) { return d.libelle === departement; })[0];
      if (choisi && cartes.some(function (c) { return c.code === choisi.code; })) codeDep = choisi.code;
    }
    if (!cartes.some(function (c) { return c.code === codeDep; })) codeDep = cartes[0].code;
    var options = cartes.map(function (c) { return '<option value="' + c.code + '"' + (c.code === codeDep ? ' selected' : '') + '>' + echapper(c.nom) + ' (' + c.code + ') · ' + c.communes + ' communes</option>'; }).join("");
    vue.innerHTML = entete +
      '<p class="sourdine">Quels maires ont déjà parrainé un candidat hors des grands partis en 2017 ou 2022, et lesquels sont encore en place : de quoi savoir à quelle porte frapper pour les parrainages. ' +
      'Parrainages du Conseil constitutionnel croisés avec les maires élus en mars 2026 (Répertoire national des élus). Aucun nom de personne : l’année et le candidat parrainé suffisent au repérage.</p>' +
      '<label for="carte-dep">Département</label><select id="carte-dep" class="champ">' + options + '</select>' +
      '<div id="carte-maires"><p class="chargement">Chargement de la carte…</p></div>' + pied();
    document.getElementById("carte-dep").addEventListener("change", function () { location.hash = "#/carte?dep=" + encodeURIComponent(this.value); });
    var entree = cartes.filter(function (c) { return c.code === codeDep; })[0];
    var conteneur = document.getElementById("carte-maires");
    var promesse = cartesChargees[entree.code] ? Promise.resolve(cartesChargees[entree.code])
      : fetch(entree.fichier).then(function (r) { if (!r.ok) throw new Error("réponse " + r.status); return r.json(); }).then(function (c) { cartesChargees[entree.code] = c; return c; });
    promesse.then(function (carte) {
      if (document.getElementById("carte-maires") === conteneur) rendreCarteMaires(carte, conteneur);
    }).catch(function (erreur) {
      conteneur.innerHTML = '<p class="sourdine">La carte n’a pas pu être chargée (' + echapper(erreur.message) + '). Hors ligne, seules les cartes déjà ouvertes une fois sont disponibles.</p>';
    });
  }
  function rendreCarteMaires(carte, conteneur) {
    var D = carte.communes, W = carte.largeur, H = carte.hauteur, CAT = {}, COULEUR = {};
    carte.categories.forEach(function (c) { CAT[c[0]] = c[1] + " : " + c[2]; COULEUR[c[0]] = c[3]; });
    var normalises = D.map(function (d) { return normaliser(d[0]); });
    var chemins = D.map(function (d, i) { return '<path d="' + d[4] + '" fill="' + COULEUR[d[1]] + '" data-i="' + i + '"/>'; }).join("");
    var legende = carte.categories.map(function (c) {
      return '<li><span class="pastille-carte" style="background:' + c[3] + '"></span><div><strong>' + echapper(c[1]) + '</strong> · ' + nombre(carte.effectifs[c[0]] || 0) + ' commune' + ((carte.effectifs[c[0]] || 0) > 1 ? 's' : '') + '<br>' + echapper(c[2]) + '</div></li>';
    }).join("");
    var sources = Object.keys(carte.telechargements || {}).sort().map(function (n) { return n.split(".")[0] + " le " + dateFr(carte.telechargements[n].le); }).join(", ");
    conteneur.innerHTML =
      '<div class="carte-maires"><svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" aria-label="Carte des communes, ' + echapper(carte.nom) + '">' +
      '<g class="communes">' + chemins + '</g><g class="etiquettes"></g></svg>' +
      '<div class="outils-carte"><button type="button" data-z="in" aria-label="Zoom avant">+</button><button type="button" data-z="out" aria-label="Zoom arrière">−</button><button type="button" data-z="tout" aria-label="Vue entière">⌂</button></div></div>' +
      '<p class="sourdine petit">Pincer ou molette : zoom. Glisser : déplacer. Toucher une commune : sa fiche.</p>' +
      '<input type="search" class="champ" id="carte-q" placeholder="Chercher une commune…" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Chercher une commune">' +
      '<ul class="resultats-carte carte" id="carte-res" hidden></ul>' +
      '<div class="carte fiche-carte" id="carte-fiche"><p class="sourdine" style="margin:0">Touchez une commune, ou cherchez-la : sa fiche s’affiche ici.</p></div>' +
      '<div class="carte"><h2 style="margin-top:0">Légende · ' + echapper(carte.nom) + '</h2><ul class="legende-carte">' + legende + '</ul>' +
      '<p class="sourdine petit">Les cercles sont un classement de la machine. Tableau calculé le ' + dateFr(carte.date_cibles) + ', carte du ' + dateFr(carte.date_carte) + ', ' + D.length + ' communes.' + (sources ? ' Téléchargements : ' + echapper(sources) + '.' : '') +
      ' Données : conseil-constitutionnel.fr (parrainages 2017 et 2022), data.gouv.fr (Répertoire national des élus), geo.api.gouv.fr (contours et population).</p></div>';
    var bloc = conteneur.querySelector(".carte-maires"), svg = bloc.querySelector("svg"), gc = svg.querySelector(".communes"), gl = svg.querySelector(".etiquettes");
    var fiche = document.getElementById("carte-fiche"), q = document.getElementById("carte-q"), res = document.getElementById("carte-res");
    var vb = { x: 0, y: 0, w: W, h: H }, sel = -1, hits = [], pointeurs = {}, pince = null, drag = null;
    var RANG = { A: 0, B: 1, H: 2, N: 3 }, SERRE = { A: 0, B: 0, H: 0.45, N: 0.95 };
    var ORDRE = D.map(function (d, i) { return i; }).sort(function (a, b) { return (RANG[D[a][1]] - RANG[D[b][1]]) || ((D[b][2] || 0) - (D[a][2] || 0)); });
    function geo() { var r = svg.getBoundingClientRect(), s = Math.min(r.width / vb.w, r.height / vb.h); return { s: s, ox: r.left + (r.width - vb.w * s) / 2, oy: r.top + (r.height - vb.h * s) / 2 }; }
    function clamp() { var m = Math.min(vb.w, vb.h) / 2; vb.x = Math.max(-m, Math.min(W - vb.w + m, vb.x)); vb.y = Math.max(-m, Math.min(H - vb.h + m, vb.y)); }
    var enAttente = false;
    function appl() { svg.setAttribute("viewBox", vb.x + " " + vb.y + " " + vb.w + " " + vb.h); if (!enAttente) { enAttente = true; requestAnimationFrame(function () { enAttente = false; etiquettes(); }); } }
    function etiquettes() {
      // les noms s'écrivent sans se chevaucher : couleurs chaudes d'abord, puis les plus peuplées ; les grises seulement quand le nom tient
      var s = geo().s, px = 12, fs = px / s, th = px + 3, pose = [], out = [];
      var ordre = sel >= 0 ? [sel].concat(ORDRE) : ORDRE;
      for (var k = 0; k < ordre.length; k++) {
        var i = ordre[k], d = D[i];
        if (d[5] < vb.x - 20 || d[5] > vb.x + vb.w + 20 || d[6] < vb.y || d[6] > vb.y + vb.h) continue;
        var tw = d[0].length * px * 0.58 + 4;
        if (i !== sel && d[7] * s < tw * SERRE[d[1]]) continue;
        var x0 = (d[5] - vb.x) * s - tw / 2, y0 = (d[6] - vb.y) * s - th / 2, x1 = x0 + tw, y1 = y0 + th, ok = true;
        for (var j = 0; j < pose.length; j++) { var p = pose[j]; if (x0 < p[2] && x1 > p[0] && y0 < p[3] && y1 > p[1]) { ok = false; break; } }
        if (!ok) continue;
        pose.push([x0, y0, x1, y1]);
        out.push('<text x="' + d[5] + '" y="' + d[6] + '" font-size="' + fs.toFixed(2) + '" class="g' + d[1] + (i === sel ? ' sel' : '') + '">' + echapper(d[0]) + '</text>');
      }
      gl.innerHTML = out.join("");
    }
    function zoomAt(ux, uy, f) { var nw = Math.max(W / 60, Math.min(W * 1.4, vb.w * f)); f = nw / vb.w; vb.x = ux - (ux - vb.x) * f; vb.y = uy - (uy - vb.y) * f; vb.w = nw; vb.h *= f; clamp(); appl(); }
    function zoomCentre(f) { zoomAt(vb.x + vb.w / 2, vb.y + vb.h / 2, f); }
    function tout() { vb = { x: 0, y: 0, w: W, h: H }; appl(); }
    function point(e) { var g = geo(); return { x: vb.x + (e.clientX - g.ox) / g.s, y: vb.y + (e.clientY - g.oy) / g.s }; }
    function texteFiche(i) {
      var d = D[i], html = '<p><strong>' + echapper(d[0]) + '</strong>' + (d[2] ? ' · ' + nombre(d[2]) + ' hab.' : '') + '</p><p>' + echapper(CAT[d[1]]) + '</p>';
      if (d[3]) html += '<p class="meta">' + d[3].split(" | ").map(echapper).join("<br>") + '</p>';
      return html;
    }
    function choisir(i, centrer) {
      if (sel >= 0) { var o = gc.querySelector('[data-i="' + sel + '"]'); if (o) o.classList.remove("sel"); }
      sel = i;
      var p = gc.querySelector('[data-i="' + i + '"]'); p.classList.add("sel"); gc.appendChild(p);
      fiche.innerHTML = texteFiche(i);
      if (centrer) { var d = D[i], bw = d[10] - d[8], bh = d[11] - d[9], w = Math.max(bw * 3, bh * 3 * W / H, W / 10); vb.w = w; vb.h = w * H / W; vb.x = (d[8] + d[10]) / 2 - vb.w / 2; vb.y = (d[9] + d[11]) / 2 - vb.h / 2; clamp(); appl(); }
      else etiquettes();
    }
    svg.addEventListener("wheel", function (e) { e.preventDefault(); var p = point(e); zoomAt(p.x, p.y, e.deltaY < 0 ? 0.8 : 1.25); }, { passive: false });
    svg.addEventListener("dblclick", function (e) { e.preventDefault(); var p = point(e); zoomAt(p.x, p.y, 0.5); });
    svg.addEventListener("pointerdown", function (e) {
      pointeurs[e.pointerId] = { x: e.clientX, y: e.clientY };
      svg.setPointerCapture(e.pointerId);
      var ids = Object.keys(pointeurs);
      if (ids.length === 2) {   // deux doigts : un pincement remplace le glisser
        var a = pointeurs[ids[0]], b = pointeurs[ids[1]];
        pince = { d: Math.hypot(a.x - b.x, a.y - b.y), w: vb.w, h: vb.h, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: vb.x, vy: vb.y, s: geo().s };
        drag = null;
      } else if (ids.length === 1 && e.button === 0) {
        drag = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y, s: geo().s, moved: false, t: e.target };
      }
    });
    svg.addEventListener("pointermove", function (e) {
      if (!pointeurs[e.pointerId]) return;
      pointeurs[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointeurs);
      if (pince && ids.length >= 2) {
        var a = pointeurs[ids[0]], b = pointeurs[ids[1]], dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        var f = Math.max(W / 60, Math.min(W * 1.4, pince.w * pince.d / dist)) / pince.w;
        var ux = pince.vx + (pince.cx - geo().ox) / pince.s, uy = pince.vy + (pince.cy - geo().oy) / pince.s;
        vb.w = pince.w * f; vb.h = pince.h * f; vb.x = ux - (ux - pince.vx) * f; vb.y = uy - (uy - pince.vy) * f;
        var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        vb.x -= (mx - pince.cx) / pince.s * f; vb.y -= (my - pince.cy) / pince.s * f;
        clamp(); appl(); return;
      }
      if (drag) {
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; svg.classList.add("drag"); }
        if (drag.moved) { vb.x = drag.vx - dx / drag.s; vb.y = drag.vy - dy / drag.s; clamp(); appl(); }
      }
    });
    function finPointeur(e) {
      delete pointeurs[e.pointerId];
      if (Object.keys(pointeurs).length < 2) pince = null;
      var t = drag && drag.t, moved = drag && drag.moved;
      drag = null; svg.classList.remove("drag");
      if (e.type === "pointerup" && !moved && t && t.tagName === "path" && t.dataset.i !== undefined) choisir(+t.dataset.i, false);
    }
    svg.addEventListener("pointerup", finPointeur);
    svg.addEventListener("pointercancel", finPointeur);
    bloc.querySelectorAll(".outils-carte button").forEach(function (b) {
      b.addEventListener("click", function () { var z = b.getAttribute("data-z"); if (z === "in") zoomCentre(0.8); else if (z === "out") zoomCentre(1.25); else tout(); });
    });
    function chercher() {
      var v = normaliser(q.value).trim();
      hits.forEach(function (i) { var p = gc.querySelector('[data-i="' + i + '"]'); if (p) p.classList.remove("hit"); });
      hits = [];
      if (v.length < 2) { res.hidden = true; res.innerHTML = ""; return; }
      for (var i = 0; i < D.length; i++) if (normalises[i].indexOf(v) >= 0) hits.push(i);
      hits.sort(function (a, b) { return (normalises[a].indexOf(v) - normalises[b].indexOf(v)) || D[a][0].localeCompare(D[b][0], "fr"); });
      hits.forEach(function (i) { gc.querySelector('[data-i="' + i + '"]').classList.add("hit"); });
      res.hidden = false;
      res.innerHTML = hits.slice(0, 8).map(function (i, k) { return '<li data-i="' + i + '"' + (k === 0 ? ' class="k"' : '') + '>' + echapper(D[i][0]) + (D[i][2] ? '&nbsp;<span class="meta">· ' + nombre(D[i][2]) + ' hab.</span>' : '') + '</li>'; }).join("") +
        (hits.length > 8 ? '<li class="meta">… ' + (hits.length - 8) + ' autres</li>' : '') + (hits.length ? '' : '<li class="meta">Aucune commune de ce nom.</li>');
    }
    q.addEventListener("input", chercher);
    q.addEventListener("keydown", function (e) { if (e.key === "Enter" && hits.length) { choisir(hits[0], true); q.blur(); } else if (e.key === "Escape") { q.value = ""; chercher(); q.blur(); } });
    res.addEventListener("click", function (e) { var li = e.target.closest("li"); if (li && li.dataset.i !== undefined) { choisir(+li.dataset.i, true); document.getElementById("carte-maires").scrollIntoView({ behavior: "smooth", block: "start" }); } });
    window.addEventListener("resize", etiquettes);
    etiquettes();
  }
  function afficherAPropos() {
    vue.innerHTML = '<h1>À propos</h1>' +
      '<div class="carte"><p><strong>' + echapper(donnees.titre) + '</strong>, ' + echapper(donnees.accroche) + ' : met le cahier de doléances de npolony.fr dans la poche de celui qui va au-devant des gens : lire ce que dit le cahier sur un sujet, voir ce qui vient de son département, montrer où déposer, noter une parole entendue.</p>' +
      '<p>' + nombre(donnees.total) + ' contributions publiques relevées le ' + dateFr(donnees.date_donnees) + ', ' + donnees.rubriques.length + ' synthèses relues, ' + donnees.departements.length + ' départements. Chaque numéro cité renvoie à sa page publique.</p>' +
      (donnees.programme ? '<p>Le programme du mouvement (' + donnees.programme.livres_publies + ' livres publiés sur ' + donnees.programme.livres + ', ' + donnees.programme.propositions_publiees + ' propositions, relevés le ' + dateFr(donnees.programme.date_releve) + ') est rangé en face des rubriques du cahier, lien par lien.</p>' : '') +
      (function () { var n = donnees.rubriques.filter(function (r) { return r.condense; }).length;
        return n ? '<p>Le condensé, les propositions par fréquence et les désaccords de chaque rubrique, est calculé par programme depuis la mesure que propose chaque contribution ; ' + n + ' rubriques sur ' + donnees.rubriques.length + ' l’ont, les autres sont en cours de calcul.</p>' : ''; })() +
      (donnees.programmes_2019_2026 ? '<p>« 2019 et 2026 » compare le Grand Débat national de 2019 (contributions publiques, data.gouv.fr) et le cahier de 2026 à la même grille, quatre thèmes, et pose en face les titres du sommaire de L’Avenir en commun ; la page est la même que celle du dossier, lue au moment de la construction' + ((donnees.programmes_2019_2026_departements || []).length ? ', et la même comparaison se lit département par département, côté 2019 les seules contributions du département (' + donnees.programmes_2019_2026_departements.map(function (d) { return d.nom; }).join(", ") + ')' : '') + '.</p>' : "") +
      (donnees.methode_probables ? '<p>Les solutions les plus probables rangent ces familles d’abord par précédent réel : ce qui a déjà été appliqué ailleurs et ce que ça a donné, puis ce qui a été essayé avec des résultats discutés, puis ce qui séduit sans avoir jamais été essayé. Le précédent est jugé par une IA locale puis relu par une seconde ; il se vérifie sur pièces avant d’être cité.</p>' : '') +
      ((donnees.cartes || []).length ? '<p>La carte des maires (' + donnees.cartes.map(function (c) { return c.nom; }).join(", ") + ') croise les parrainages 2017 et 2022 du Conseil constitutionnel avec le répertoire public des élus ; elle ne nomme personne, ni maire ni parrain, et ne dit rien du travail du comité.</p>' : '') +
      '<p style="margin:0">Page construite le ' + dateFr(donnees.date_construction) + ' par un programme ; les chiffres et les graphiques sont comptés, pas écrits à la main.</p></div>' +
      '<div class="carte"><h3>Ce que la page ne fait pas</h3>' +
      '<p>Elle ne collecte rien : pas de mesure d’audience, pas de compte, rien chargé du réseau ; elle ne fait que proposer des liens, vers npolony.fr et vers la mesure des chaînes. Les notes et le département choisi restent dans ce téléphone.</p>' +
      '<p>Elle n’analyse pas les médias : <a href="' + donnees.url_chaines + '" rel="noopener" target="_blank">Ce que disent les chaînes</a>, la mesure de ce dont parlent CNews, BFM, Europe 1 et franceinfo, est publiée à part par Mani & Cie, bureau d’études indépendant de tout parti, avec sa méthode et ses données ; eTract y renvoie depuis le condensé des rubriques qu’elle mesure.</p>' +
      '<p style="margin:0">Elle ne porte ni logo ni couleur du mouvement : c’est un outil de lecture et de terrain construit par un bénévole à partir de contributions publiques. Rien n’est publié au nom de la campagne sans l’accord du comité.</p></div>' +
      '<div class="boutons"><a class="bouton secondaire" href="' + donnees.url_cahier + '" rel="noopener" target="_blank">Le cahier sur npolony.fr</a>' +
      '<a class="bouton" href="' + donnees.url_don + '" rel="noopener" target="_blank">Soutenir</a></div>' +
      pied();
  }

  // ---- les routes
  function router() {
    var ancre = location.hash.replace(/^#\/?/, "");
    var chemin = ancre.split("?")[0];
    var parametres = new URLSearchParams(ancre.split("?")[1] || "");
    var route = "accueil";
    effacerRecherche();
    ouvrirTiroir(false);
    if (chemin.indexOf("rubrique/") === 0) { route = "rubrique"; afficherRubrique(chemin.slice(9)); }
    else if (chemin === "departement") { route = "departement"; afficherDepartement(); }
    else if (chemin === "deposer") { route = "deposer"; afficherDeposer(); }
    else if (chemin === "noter") { route = "noter"; afficherNoter(parametres); }
    else if (chemin === "programme") { route = "programme"; afficherProgramme(); }
    else if (chemin === "2019-et-2026") { route = "2019-et-2026"; afficher20192026(parametres); }
    else if (chemin === "condense") { route = "condense"; afficherCondense(); }
    else if (chemin === "bilan") { route = "bilan"; afficherBilan(); }
    else if (chemin === "carte") { route = "carte"; afficherCarte(parametres); }
    else if (chemin === "a-propos") { route = "a-propos"; afficherAPropos(); }
    else afficherAccueil();
    routeCourante = route;
    ancreCourante = ancre;
    document.querySelectorAll(".barre-basse a, .tiroir a[data-route]").forEach(function (a) {
      a.classList.toggle("actif", a.getAttribute("data-route") === route);
    });
    window.scrollTo(0, 0);
  }

  fetch("donnees.json?v=c4dcb04934").then(function (r) { return r.json(); }).then(function (d) {
    donnees = d;
    document.title = d.titre;
    // les contributions arrivent en tableau plat [numéro, titre, indice de rubrique, soutiens, indice de département]
    contributions = d.contributions.map(function (c) {
      return { numero: c[0], titre: c[1], rubrique: d.rubriques[c[2]], soutiens: c[3], departement: d.departements[c[4]],
               url: d.url_probleme_modele.replace("{numero}", c[0]), normalise: null };
    });
    var garde = lireStockage(CLE_DEPARTEMENT, "");
    if (garde && !d.departements.some(function (x) { return x.libelle === garde; })) garde = "";   // un libellé qui n'existe plus
    departement = garde;
    recalculerLocales();
    rendrePastille();
    window.addEventListener("hashchange", router);
    router();
  }).catch(function (erreur) {
    vue.innerHTML = '<p>Impossible de lire donnees.json : ' + echapper(erreur.message) + '</p>';
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(function () { /* hors https ou navigateur ancien : la page marche quand même */ });
    // Quand une nouvelle version prend la main (nouvelle construction), la page se recharge une fois d'elle-même :
    // sans ça, l'ancienne version restait affichée jusqu'au second rechargement (constaté le 1er décembre 2026, 17 h 27).
    var dejaRecharge = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (dejaRecharge) return;
      dejaRecharge = true;
      location.reload();
    });
  }

  // L'iPhone (5 décembre 2026, Didier : « ces gens à Paris, ils ont tous des iPhone ») : Safari n'offre jamais
  // d'installer une page web ; on montre donc le geste, une fois, sur iPhone et iPad seulement, tant que l'appli
  // n'est pas déjà ouverte depuis l'écran d'accueil. Fermé, il ne revient plus.
  (function () {
    var ua = navigator.userAgent || "";
    var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var installee = window.navigator.standalone === true || (window.matchMedia && matchMedia("(display-mode: standalone)").matches);
    var vu = false;
    try { vu = localStorage.getItem("bandeau-iphone-ferme") === "1"; } catch (e) { /* navigation privée */ }
    if (!ios || installee || vu) return;
    var partage = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 12v8h14v-8"/></svg>';
    var b = document.createElement("div");
    b.className = "bandeau-iphone";
    b.setAttribute("role", "note");
    b.innerHTML = "Pour l'avoir comme une appli : touchez " + partage + " <b>Partager</b>, puis <b>Sur l'écran d'accueil</b>."
      + '<button type="button" aria-label="Fermer">×</button>';
    b.querySelector("button").addEventListener("click", function () {
      b.remove();
      try { localStorage.setItem("bandeau-iphone-ferme", "1"); } catch (e) { /* tant pis */ }
    });
    document.body.appendChild(b);
  })();
})();

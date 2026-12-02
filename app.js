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
    html += '<p class="sourdine petit" style="margin-bottom:0">Une contribution qui propose deux mesures compte dans deux familles ; les soutiens éclairent le classement, ils ne le font pas. ' + echapper(c.methode) + '</p></section>';
    return html;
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
      blocCondense(r) +
      '<h2>Ce que dit le cahier</h2>' +
      '<div class="synthese">' + r.html + '</div>' +
      '<h2 id="chiffres">En chiffres</h2>' +
      '<div class="carte"><h3>Les contributions les plus soutenues</h3>' + r.graphique_soutiens + '</div>' +
      '<div class="carte"><h3>Les départements qui en parlent le plus</h3>' + r.graphique_departements + '</div>' +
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
  function afficherProgramme() {
    if (!donnees.programme) {
      vue.innerHTML = '<h1>Le programme</h1><p class="sourdine">Le programme n’a pas été relevé lors de cette construction.</p>' + pied();
      return;
    }
    var p = donnees.programme;
    var livres = p.elements.filter(function (e) { return e.rayon === "livre"; });
    var propositions = p.elements.filter(function (e) { return e.rayon !== "livre"; });
    var html = '<h1>Le programme en face du cahier</h1>' +
      '<p class="sourdine">Le projet « Nous sommes la France » s’écrit livre par livre sur <a href="' + p.url + '" rel="noopener" target="_blank">npolony.fr</a> : ' +
      p.livres_publies + ' livres publiés sur ' + p.livres + ', ' + p.propositions_publiees + ' propositions, relevés le ' + dateFr(p.date_releve) + '. ' +
      'Chaque élément est rangé en face des rubriques du cahier dont il parle ; toucher une rubrique ouvre le cahier.</p>' +
      '<h2 class="groupe-titre">Les livres · ' + livres.length + '</h2><div class="carte">' + livres.map(function (e) { return elementProgramme(e, true); }).join("") + '</div>' +
      '<h2 class="groupe-titre">Les propositions · ' + propositions.length + '</h2><div class="carte">' + propositions.map(function (e) { return elementProgramme(e, true); }).join("") + '</div>' +
      '<p class="sourdine petit">Le rapprochement est calculé : par la doléance que la page cite quand il y en a une, sinon par le nom du livre ou le vocabulaire commun avec le cahier.</p>' +
      pied();
    vue.innerHTML = html;
  }

  // ---- à propos
  function afficherAPropos() {
    vue.innerHTML = '<h1>À propos</h1>' +
      '<div class="carte"><p><strong>' + echapper(donnees.titre) + '</strong>, ' + echapper(donnees.accroche) + ' : met le cahier de doléances de npolony.fr dans la poche de celui qui va au-devant des gens : lire ce que dit le cahier sur un sujet, voir ce qui vient de son département, montrer où déposer, noter une parole entendue.</p>' +
      '<p>' + nombre(donnees.total) + ' contributions publiques relevées le ' + dateFr(donnees.date_donnees) + ', ' + donnees.rubriques.length + ' synthèses relues, ' + donnees.departements.length + ' départements. Chaque numéro cité renvoie à sa page publique.</p>' +
      (donnees.programme ? '<p>Le programme du mouvement (' + donnees.programme.livres_publies + ' livres publiés sur ' + donnees.programme.livres + ', ' + donnees.programme.propositions_publiees + ' propositions, relevés le ' + dateFr(donnees.programme.date_releve) + ') est rangé en face des rubriques du cahier, lien par lien.</p>' : '') +
      (function () { var n = donnees.rubriques.filter(function (r) { return r.condense; }).length;
        return n ? '<p>Le condensé, les propositions par fréquence et les désaccords de chaque rubrique, est calculé par programme depuis la mesure que propose chaque contribution ; ' + n + ' rubriques sur ' + donnees.rubriques.length + ' l’ont, les autres sont en cours de calcul.</p>' : ''; })() +
      '<p style="margin:0">Page construite le ' + dateFr(donnees.date_construction) + ' par un programme ; les chiffres et les graphiques sont comptés, pas écrits à la main.</p></div>' +
      '<div class="carte"><h3>Ce que la page ne fait pas</h3>' +
      '<p>Elle ne collecte rien : pas de mesure d’audience, pas de compte, rien chargé du réseau à part les liens vers npolony.fr. Les notes et le département choisi restent dans ce téléphone.</p>' +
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
    else if (chemin === "condense") { route = "condense"; afficherCondense(); }
    else if (chemin === "a-propos") { route = "a-propos"; afficherAPropos(); }
    else afficherAccueil();
    routeCourante = route;
    document.querySelectorAll(".barre-basse a, .tiroir a[data-route]").forEach(function (a) {
      a.classList.toggle("actif", a.getAttribute("data-route") === route);
    });
    window.scrollTo(0, 0);
  }

  fetch("donnees.json?v=69fc91d0bc").then(function (r) { return r.json(); }).then(function (d) {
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
})();

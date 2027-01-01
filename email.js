/* Alerte de faute de frappe dans l'adresse email, avant le paiement (billetteries et abonnement).
   « prenom@putlook.com » affiche « Tu voulais dire prenom@outlook.com ? ».
   La personne peut toujours garder son adresse : rien n'est corrigé sans son accord. */
(function(){
  var NOMS = { gmail: 'com', outlook: 'com', hotmail: 'com', icloud: 'com', yahoo: 'fr', live: 'fr', orange: 'fr', wanadoo: 'fr', laposte: 'net', protonmail: 'com', proton: 'me' };
  // Vrais domaines qui ressemblent à un autre : jamais d'alerte.
  var VRAIS = ['mail', 'email', 'ymail', 'gmx', 'free', 'sfr', 'aol', 'me', 'mac', 'msn', 'hey', 'neuf', 'bbox', 'numericable', 'aliceadsl', 'rocketmail', 'googlemail'];
  var FINS = ['', 'c', 'co', 'cm', 'om', 'con', 'cmo', 'ocm', 'comm', 'coom', 'cim', 'cpm', 'vom', 'xom', 'col', 'f', 'r', 'fe', 'ft', 'fd', 'frr', 'rf', 'ne', 'nte', 'nett'];

  // Nombre de fautes entre deux mots (lettre en trop, oubliée, changée ou inversée).
  function ecart(a, b){
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 0; j <= b.length; j++) { d[0][j] = j; }
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) d[i][j] = Math.min(d[i][j], d[i-2][j-2] + 1);
    }
    return d[a.length][b.length];
  }

  function suggestion(email){
    var at = email.lastIndexOf('@');
    if (at < 1) return null;
    var domaine = email.slice(at + 1).toLowerCase(), point = domaine.indexOf('.');
    var nom = point < 0 ? domaine : domaine.slice(0, point), fin = point < 0 ? '' : domaine.slice(point + 1);
    if (VRAIS.indexOf(nom) >= 0) return null;
    var bon = null, mieux = 99;
    Object.keys(NOMS).forEach(function(n){
      var e = ecart(nom, n), max = n.length >= 7 ? 2 : (n.length >= 5 ? 1 : 0);
      if (e <= max && e < mieux) { mieux = e; bon = n; }
    });
    if (!bon) return null;
    var seul = bon === 'gmail' || bon === 'icloud'; // n'existent qu'en .com
    if (seul || FINS.indexOf(fin) >= 0) fin = (!seul && /^(f|r|fe|ft|fd|frr|rf)$/.test(fin) && bon !== 'laposte') ? 'fr' : NOMS[bon];
    var propose = bon + '.' + fin;
    return propose === domaine ? null : email.slice(0, at + 1) + propose;
  }
  window.suggestionEmail = suggestion;

  var champ = document.getElementById('fEmail');
  var bouton = document.getElementById('buyBtn');
  var form = bouton ? null : document.getElementById('form');
  if (!champ || !(bouton || form)) return;

  var style = document.createElement('style');
  style.textContent =
    '#alerteEmail{margin-top:10px;padding:14px 16px;background:#faf8f2;color:#1a020b;border-radius:10px;font:15px/1.45 Inter,system-ui,sans-serif}' +
    '#alerteEmail p{margin:0;color:#1a020b;font-size:15px}#alerteEmail strong{overflow-wrap:anywhere}' +
    '#alerteEmail div{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}' +
    '#alerteEmail button{flex:1 1 150px;min-height:44px;padding:8px 14px;border-radius:999px;border:1px solid #1a020b;background:transparent;color:#1a020b;font:600 14px Inter,system-ui,sans-serif;cursor:pointer}' +
    '#alerteEmail button:first-child{background:#1a020b;color:#faf8f2}' +
    '#alerteEmail button:focus-visible{outline:2px solid #c9a35a;outline-offset:2px}';
  document.head.appendChild(style);

  var gardee = null, boite = null;
  function fermer(){ if (boite) { boite.remove(); boite = null; } champ.removeAttribute('aria-describedby'); }
  function creer(){
    fermer();
    boite = document.createElement('div');
    boite.id = 'alerteEmail';
    boite.setAttribute('role', 'alert');
    champ.parentNode.appendChild(boite);
    champ.setAttribute('aria-describedby', 'alerteEmail');
    return boite.appendChild(document.createElement('p'));
  }

  // Renvoie true si l'adresse peut partir au paiement.
  function verifier(){
    var email = champ.value.trim();
    if (!email) { fermer(); return true; } // le message « champ vide » existe déjà
    if (email === gardee) return true;
    var s = suggestion(email), p;
    if (!s) {
      if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { fermer(); return true; }
      p = creer();
      p.textContent = 'Vérifie ton adresse email : elle n\'a pas l\'air complète.';
      return false;
    }
    p = creer();
    p.appendChild(document.createTextNode('Tu voulais dire '));
    p.appendChild(document.createElement('strong')).textContent = s;
    p.appendChild(document.createTextNode(form ? ' ? Ta confirmation part à cette adresse.' : ' ? Ton billet part à cette adresse.'));
    var d = boite.appendChild(document.createElement('div'));
    var oui = d.appendChild(document.createElement('button')), non = d.appendChild(document.createElement('button'));
    oui.type = non.type = 'button';
    oui.textContent = 'Oui, corriger';
    non.textContent = 'Non, garder la mienne';
    oui.addEventListener('click', function(){ champ.value = s; fermer(); champ.focus(); });
    non.addEventListener('click', function(){ gardee = email; fermer(); });
    return false;
  }

  champ.addEventListener('change', function(){ verifier(); });
  function barrage(e){
    if (verifier()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    boite.scrollIntoView({ block: 'center' });
    (boite.querySelector('button') || champ).focus({ preventScroll: true });
  }
  // En phase de capture sur le document : passe avant le code de paiement de la page.
  document.addEventListener(bouton ? 'click' : 'submit', function(e){
    if (bouton ? bouton.contains(e.target) : e.target === form) barrage(e);
  }, true);
})();

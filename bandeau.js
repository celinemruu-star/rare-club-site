/* Bandeau « Accepter / Refuser » pour la mesure d'audience, commun à toutes les pages publiques.
   Le choix est gardé sur l'appareil du visiteur (rareClubCookiePrefs) et reste modifiable
   en bas de l'accueil, dans « Gérer les cookies ». loadAnalytics() est défini dans chaque page. */
(function(){
  var CLE = 'rareClubCookiePrefs';
  function choixFait(){
    try { return typeof JSON.parse(localStorage.getItem(CLE) || '{}').analytics === 'boolean'; }
    catch(e){ return false; }
  }
  if (choixFait()) return;

  var style = document.createElement('style');
  style.textContent =
    '#bandeau{position:fixed;left:16px;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:40;max-width:560px;margin:0 auto;box-sizing:border-box;padding:16px 18px;background:#260c17;border:1px solid rgba(250,248,242,.3);border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.5);color:#faf8f2;font:14px/1.5 Inter,system-ui,sans-serif}' +
    '#bandeau p{margin:0 0 12px}' +
    '#bandeau .choix{display:flex;gap:10px}' +
    '#bandeau button{flex:1;min-height:44px;border-radius:999px;border:1px solid #faf8f2;background:transparent;color:#faf8f2;font:600 14px Inter,system-ui,sans-serif;cursor:pointer}' +
    '#bandeau button:hover{background:#faf8f2;color:#1a020b}' +
    '#bandeau button:focus-visible{outline:2px solid #ecd299;outline-offset:2px}' +
    '#bandeau .en{display:none} body.lang-en #bandeau .fr{display:none} body.lang-en #bandeau .en{display:inline}';
  document.head.appendChild(style);

  var b = document.createElement('div');
  b.id = 'bandeau';
  b.setAttribute('role', 'region');
  b.setAttribute('aria-label', 'Cookies');
  b.innerHTML =
    '<p><span class="fr">On aimerait mesurer les visites pour améliorer le site, avec Google Analytics et Microsoft Clarity. Tu es d\'accord ?</span>' +
    '<span class="en">We\'d like to measure visits to improve the site, with Google Analytics and Microsoft Clarity. Is that OK?</span></p>' +
    '<div class="choix"><button type="button" data-choix="non"><span class="fr">Refuser</span><span class="en">Decline</span></button>' +
    '<button type="button" data-choix="oui"><span class="fr">Accepter</span><span class="en">Accept</span></button></div>';
  document.body.appendChild(b);

  // De la place en bas de page, pour que le bandeau ne cache jamais le bouton de paiement.
  var margeAvant = document.body.style.paddingBottom;
  document.body.style.paddingBottom = (b.offsetHeight + 32) + 'px';
  function fermer(){
    b.remove();
    document.body.style.paddingBottom = margeAvant;
  }

  b.addEventListener('click', function(e){
    var bouton = e.target.closest('[data-choix]');
    if (!bouton) return;
    var ok = bouton.getAttribute('data-choix') === 'oui';
    try { localStorage.setItem(CLE, JSON.stringify({ analytics: ok })); } catch(err){}
    var reglage = document.getElementById('cookieAnalytics');
    if (reglage) reglage.checked = ok;
    fermer();
    if (ok) loadAnalytics();
  });

  // Choix enregistré depuis « Gérer les cookies » : le bandeau n'a plus de raison d'être.
  var enregistrer = document.getElementById('cookieSave');
  if (enregistrer) enregistrer.addEventListener('click', fermer);
})();

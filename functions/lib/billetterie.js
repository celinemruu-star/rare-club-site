// Source unique pour les soirées payantes : titres, nombre de places et tarifs.
// Les tarifs affichés dans billetterie-evenement-X.html doivent rester identiques à ceux-ci :
// c'est toujours le tarif d'ici qui est facturé.

const PACKS = {
  pack3: { label: 'Pack nominatif de 3 soirées', price: 42, places: 1 },
  pack5: { label: 'Pack nominatif de 5 soirées', price: 60, places: 1 },
};

function options(single, duo) {
  return {
    single: { label: 'Billet unique', price: single, places: 1 },
    duo: { label: 'Je viens accompagné(e)', price: duo, places: 2 },
    ...PACKS,
  };
}

export const EVENTS = {
  'evenement-1': {
    title: "Comment explore-t-on la vie extraterrestre ?",
    capacity: 60,
    options: { single: { label: 'Billet unique', price: 6, places: 1 } },
  },
  'evenement-2': {
    title: "Comment les profilers du FBI entrent dans la tête d'un tueur ?",
    capacity: 60,
    options: options(17, 30),
  },
  'evenement-3': {
    title: "Quelqu'un qui a vu ce qu'on ne voit jamais.",
    capacity: 60,
    options: options(19, 34),
  },
};

// Une place est gardée pendant le paiement. Stripe impose au moins 30 min de validité
// pour la page de paiement : on garde la place un peu plus longtemps qu'elle.
export const CHECKOUT_MINUTES = 31;
const HOLD_MINUTES = 35;

export function holdCutoff() {
  return new Date(Date.now() - HOLD_MINUTES * 60000).toISOString();
}

// Places prises = billets payés + paiements en cours. Paramètres : event_slug, holdCutoff().
export const TAKEN_SQL = `(SELECT COALESCE(SUM(quantity), 0) FROM billets
  WHERE event_slug = ? AND (status = 'paid' OR (status = 'pending' AND created_at > ?)))`;

// Ajoute un billet seulement s'il reste assez de places. La vérification et l'ajout se font
// dans la même requête : deux personnes ne peuvent pas prendre la même dernière place.
export async function insertIfRoom(db, b) {
  const res = await db.prepare(
    `INSERT INTO billets (id, event_slug, prenom, nom, email, option_type, option_label, quantity, amount_cents, stripe_session_id, status, checked_in, created_at, tel, source)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, ?, ?
     WHERE ${TAKEN_SQL} + ? <= ?`
  ).bind(
    b.id, b.event, b.prenom, b.nom, b.email, b.optionType, b.optionLabel, b.quantity, b.amountCents, b.status, new Date().toISOString(), b.tel || null, b.source || null,
    b.event, holdCutoff(), b.quantity, EVENTS[b.event].capacity
  ).run();
  return res.meta.changes === 1;
}

export function newId() {
  return crypto.randomUUID().slice(0, 8).toUpperCase();
}

export function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

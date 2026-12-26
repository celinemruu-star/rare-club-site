// Cloudflare Pages Function — GET /api/disponibilites
// Dit, pour chaque soirée, si elle est complète. Utilisé par les pages publiques pour
// afficher "Complet" et envoyer vers la liste d'attente.
// complet : seuls les billets payés comptent, une place en cours de paiement peut encore se libérer.
// attente : toutes les places sont payées ou en cours de paiement. Tant que c'est faux, la liste
// d'attente reste fermée.

import { EVENTS, holdCutoff, json } from '../lib/billetterie.js';

export async function onRequestGet(context) {
  const rows = await context.env.DB.prepare(
    `SELECT event_slug, SUM(CASE WHEN status = 'paid' THEN quantity ELSE 0 END) AS n, SUM(quantity) AS pris
     FROM billets WHERE status = 'paid' OR (status = 'pending' AND created_at > ?) GROUP BY event_slug`
  ).bind(holdCutoff()).all();
  const complet = {};
  const attente = {};
  for (const slug of Object.keys(EVENTS)) {
    const row = (rows.results || []).find((r) => r.event_slug === slug);
    complet[slug] = row ? row.n >= EVENTS[slug].capacity : false;
    attente[slug] = row ? row.pris >= EVENTS[slug].capacity : false;
  }
  return json({ complet, attente });
}

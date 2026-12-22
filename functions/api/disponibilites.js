// Cloudflare Pages Function — GET /api/disponibilites
// Dit, pour chaque soirée, si elle est complète. Utilisé par les pages publiques pour
// afficher "Complet" et envoyer vers la liste d'attente.
// Seuls les billets payés comptent ici : une place en cours de paiement peut encore se libérer.

import { EVENTS, json } from '../lib/billetterie.js';

export async function onRequestGet(context) {
  const rows = await context.env.DB.prepare(
    "SELECT event_slug, SUM(quantity) AS n FROM billets WHERE status = 'paid' GROUP BY event_slug"
  ).all();
  const complet = {};
  for (const slug of Object.keys(EVENTS)) {
    const row = (rows.results || []).find((r) => r.event_slug === slug);
    complet[slug] = row ? row.n >= EVENTS[slug].capacity : false;
  }
  return json({ complet });
}

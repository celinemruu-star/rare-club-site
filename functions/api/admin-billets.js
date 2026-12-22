// Cloudflare Pages Function — GET /api/admin-billets?event=evenement-1&key=XXXX
// Renvoie, pour une soirée payante : la capacité, le nombre de places prises,
// la liste des billets, et la liste d'attente associée.
// Protégé par une clé secrète (variable d'environnement ADMIN_KEY).

import { EVENTS, holdCutoff, json } from '../lib/billetterie.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get('key');

  if (!env.ADMIN_KEY || key !== env.ADMIN_KEY) {
    return json({ error: 'unauthorized' }, 401);
  }

  const event = url.searchParams.get('event');
  if (!event) return json({ error: 'missing_event' }, 400);

  const billets = await env.DB.prepare(
    `SELECT id, prenom, nom, email, tel, source, option_type, option_label, quantity, amount_cents, status, checked_in, created_at
     FROM billets WHERE event_slug = ? AND status != 'pending' ORDER BY created_at ASC`
  ).bind(event).all();

  const pending = await env.DB.prepare(
    "SELECT COALESCE(SUM(quantity), 0) AS n FROM billets WHERE event_slug = ? AND status = 'pending' AND created_at > ?"
  ).bind(event, holdCutoff()).first();

  const waitlist = await env.DB.prepare(
    `SELECT id, prenom, nom, email, tel, source, created_at
     FROM liste_attente_billets WHERE event_slug = ? ORDER BY created_at ASC`
  ).bind(event).all();

  const sold = (billets.results || []).reduce(function (sum, b) {
    return b.status === 'paid' ? sum + b.quantity : sum;
  }, 0);

  return json({
    capacity: EVENTS[event] ? EVENTS[event].capacity : null,
    sold: sold,
    pending: pending ? pending.n : 0,
    billets: billets.results || [],
    waitlist: waitlist.results || [],
  });
}

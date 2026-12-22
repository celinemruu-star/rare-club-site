// Cloudflare Pages Function — POST /api/admin-places
// Body : { key, action, ... }
//   action "add"     : { event, prenom, nom, email, tel, motif, quantity } — ajoute une réservation faite hors du site
//   action "cancel"  : { id } — retire un billet du compte (sans remboursement, sans rien supprimer)
//   action "restore" : { id } — remet un billet retiré, s'il reste de la place
//   action "remove-waitlist" : { id } — supprime définitivement une inscription en liste d'attente

import { EVENTS, TAKEN_SQL, holdCutoff, insertIfRoom, newId, json } from '../lib/billetterie.js';

const MOTIFS = ['Pack', 'Bon cadeau', 'Invité'];

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: 'invalid_json' }, 400);
  }

  if (!env.ADMIN_KEY || body.key !== env.ADMIN_KEY) {
    return json({ error: 'unauthorized' }, 401);
  }

  if (body.action === 'add') {
    const event = String(body.event || '');
    const prenom = String(body.prenom || '').trim();
    const nom = String(body.nom || '').trim();
    const email = String(body.email || '').trim();
    const tel = String(body.tel || '').trim().slice(0, 40);
    const quantity = Number(body.quantity);
    if (!Object.hasOwn(EVENTS, event)) return json({ error: 'event_unknown' }, 400);
    if (!prenom || !nom || !MOTIFS.includes(body.motif) || (quantity !== 1 && quantity !== 2)) {
      return json({ error: 'missing_fields' }, 400);
    }
    const added = await insertIfRoom(env.DB, {
      id: newId(), event, prenom, nom, email, tel, quantity,
      optionType: 'manuel', optionLabel: body.motif, amountCents: 0, status: 'paid',
    });
    return added ? json({ ok: true }) : json({ error: 'complet' }, 409);
  }

  if (body.action === 'cancel') {
    const res = await env.DB.prepare("UPDATE billets SET status = 'cancelled' WHERE id = ? AND status = 'paid'").bind(String(body.id || '')).run();
    return res.meta.changes ? json({ ok: true }) : json({ error: 'not_found' }, 404);
  }

  if (body.action === 'restore') {
    const b = await env.DB.prepare("SELECT id, event_slug, quantity FROM billets WHERE id = ? AND status = 'cancelled'").bind(String(body.id || '')).first();
    if (!b || !EVENTS[b.event_slug]) return json({ error: 'not_found' }, 404);
    const res = await env.DB.prepare(
      `UPDATE billets SET status = 'paid' WHERE id = ? AND status = 'cancelled' AND ${TAKEN_SQL} + ? <= ?`
    ).bind(b.id, b.event_slug, holdCutoff(), b.quantity, EVENTS[b.event_slug].capacity).run();
    return res.meta.changes ? json({ ok: true }) : json({ error: 'complet' }, 409);
  }

  if (body.action === 'remove-waitlist') {
    const res = await env.DB.prepare('DELETE FROM liste_attente_billets WHERE id = ?').bind(String(body.id || '')).run();
    return res.meta.changes ? json({ ok: true }) : json({ error: 'not_found' }, 404);
  }

  return json({ error: 'action_unknown' }, 400);
}

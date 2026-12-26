// Cloudflare Pages Function — POST /api/liste-attente-billet
// Enregistre une inscription sur la liste d'attente d'une soirée payante complète,
// et envoie une notification par email à RARE Club (pas à la personne inscrite).

import { EVENTS, TAKEN_SQL, holdCutoff } from '../lib/billetterie.js';

const EVENT_TITLES = {
  'evenement-1': "Comment explore-t-on la vie extraterrestre ?",
  'evenement-2': "Comment les profilers du FBI entrent dans la tête d'un tueur ?",
  'evenement-3': "Quelqu'un qui a vu ce qu'on ne voit jamais.",
};

const NOTIFY_EMAIL = 'contact.rareclub@gmail.com';

export async function onRequestPost(context) {
  const { request, env } = context;

  let data;
  try {
    data = await request.json();
  } catch (e) {
    return json({ error: 'invalid_json' }, 400);
  }

  const event = data.event;
  const prenom = (data.prenom || '').trim();
  const nom = (data.nom || '').trim();
  const email = (data.email || '').trim();
  const tel = (data.tel || '').trim();
  const source = (data.source || '').trim();

  const eventTitle = EVENT_TITLES[event];
  if (!eventTitle) return json({ error: 'event_unknown' }, 400);
  if (!prenom || !nom || !email) return json({ error: 'missing_fields' }, 400);

  // Pas de liste d'attente tant que toutes les places ne sont pas prises.
  const { pris } = await env.DB.prepare(`SELECT ${TAKEN_SQL} AS pris`).bind(event, holdCutoff()).first();
  if (pris < EVENTS[event].capacity) return json({ error: 'places_disponibles' }, 409);

  const id = crypto.randomUUID().slice(0, 8).toUpperCase();
  const now = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO liste_attente_billets (id, event_slug, prenom, nom, email, tel, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, event, prenom, nom, email, tel || null, source || null, now).run();

  try {
    await notifyRareClub(env, { id, prenom, nom, email, tel, source, eventTitle });
  } catch (err) {
    // L'inscription est déjà enregistrée même si la notification échoue.
  }

  return json({ ok: true });
}

async function notifyRareClub(env, { id, prenom, nom, email, tel, source, eventTitle }) {
  const html = `
    <!doctype html>
    <html>
    <body style="font-family:Arial,Helvetica,sans-serif; font-size:14px; color:#1a020b; padding:20px;">
      <h2 style="font-family:Georgia,serif;">Nouvelle inscription liste d'attente</h2>
      <p><strong>Soirée :</strong> ${escapeHtml(eventTitle)}</p>
      <p>
        <strong>Prénom :</strong> ${escapeHtml(prenom)}<br>
        <strong>Nom :</strong> ${escapeHtml(nom)}<br>
        <strong>Email :</strong> ${escapeHtml(email)}<br>
        <strong>Téléphone :</strong> ${escapeHtml(tel || '—')}<br>
        <strong>Connu via :</strong> ${escapeHtml(source || '—')}
      </p>
      <p style="color:#6b6457; font-size:12px;">N° inscription ${id}</p>
    </body>
    </html>
  `;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.RESEND_FROM || 'RARE Club <billets@rareclub.fr>',
      to: [NOTIFY_EMAIL],
      subject: 'Liste d\'attente — ' + eventTitle,
      html,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error('Resend error: ' + res.status + ' ' + text);
  }
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

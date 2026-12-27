// Cloudflare Pages Function — POST /api/abonnement-attente { prenom, email }
// Quand les abonnements sont complets : garde l'email des personnes à prévenir pour la prochaine vague.

import { envoyer, esc, json, NOTIFY_EMAIL, ready, restantes } from '../lib/abonnement.js';

export async function onRequestPost({ request, env }) {
  let data;
  try { data = await request.json(); } catch (e) { return json({ error: 'invalid_json' }, 400); }
  const prenom = String(data.prenom || '').trim().slice(0, 80);
  const email = String(data.email || '').trim().toLowerCase().slice(0, 200);
  if (!prenom || !/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'missing_fields' }, 400);

  const db = env.DB;
  await ready(db);
  if ((await restantes(db)) > 0) return json({ error: 'places_disponibles' }, 409);
  await db.prepare('CREATE TABLE IF NOT EXISTS abonnements_attente (email TEXT PRIMARY KEY, prenom TEXT NOT NULL, created_at TEXT NOT NULL)').run();
  const res = await db.prepare('INSERT OR IGNORE INTO abonnements_attente (email, prenom, created_at) VALUES (?, ?, ?)').bind(email, prenom, new Date().toISOString()).run();
  if (res.meta.changes) {
    const { n } = await db.prepare('SELECT COUNT(*) AS n FROM abonnements_attente').first();
    try {
      await envoyer(env, NOTIFY_EMAIL, `Prochaine vague d'abonnements : ${n} en attente — ${prenom}`,
        `<p><strong>${esc(prenom)}</strong> (${esc(email)}) veut être prévenu·e quand de nouvelles places d'abonnement ouvrent.</p><p>Personnes en attente : ${n}</p>`);
    } catch (err) {
      console.error('Resend', err); // L'inscription est enregistrée même si l'email ne part pas.
    }
  }
  return json({ ok: true });
}

// Abonnement « Les Rares » : prix, nombre de places et outils communs.
// Le prix affiché dans abonnement.html doit rester identique à celui d'ici : c'est celui-ci qui est facturé.

import { holdCutoff, json } from './billetterie.js';
export { json };

export const ABO = { label: 'Les Rares — abonnement RARE Club', price: 39, capacity: 10 };

// L'abonnement démarre le mardi 12 janvier 2027 : avant, la carte est enregistrée mais rien n'est débité.
// Même date dans abonnement.html (variable DEBUT) et dans les conditions de vente.
export const DEBUT = Date.parse('2027-01-12T10:00:00+01:00');
export const avantDebut = () => Date.now() < DEBUT - 3600e3;

// Crée la table au premier passage : rien à exécuter à la main dans la console D1.
export async function ready(db) {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS abonnements (
      id TEXT PRIMARY KEY, prenom TEXT NOT NULL, nom TEXT NOT NULL, email TEXT NOT NULL, tel TEXT, source TEXT,
      status TEXT NOT NULL, stripe_session_id TEXT UNIQUE, stripe_customer_id TEXT, stripe_subscription_id TEXT UNIQUE,
      created_at TEXT NOT NULL, ended_at TEXT)`
  ).run();
}

// Places prises = abonnés actifs + paiements en cours. Paramètre : holdCutoff().
const TAKEN = "(SELECT COUNT(*) FROM abonnements WHERE status = 'active' OR (status = 'pending' AND created_at > ?))";

export async function restantes(db) {
  const { n } = await db.prepare(`SELECT ${TAKEN} AS n`).bind(holdCutoff()).first();
  return Math.max(0, ABO.capacity - n);
}

// Vérification et ajout dans la même requête : deux personnes ne peuvent pas prendre la dernière place.
export async function reserver(db, a) {
  const res = await db.prepare(
    `INSERT INTO abonnements (id, prenom, nom, email, tel, source, status, created_at)
     SELECT ?, ?, ?, ?, ?, ?, 'pending', ? WHERE ${TAKEN} < ?`
  ).bind(a.id, a.prenom, a.nom, a.email, a.tel || null, a.source || null, new Date().toISOString(), holdCutoff(), ABO.capacity).run();
  return res.meta.changes === 1;
}

export function stripe(env, path, body) {
  return fetch('https://api.stripe.com/v1' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
}

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export async function envoyer(env, to, subject, contenu) {
  const html = `<!doctype html><html><body style="margin:0; padding:32px 16px; background:#e9e4d8;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px; margin:0 auto; background:#ffffff; border-radius:14px; overflow:hidden; border:1px solid #e4ddcf;">
      <tr><td style="background:#1a020b; padding:28px 32px; text-align:center; font-family:Georgia,'Times New Roman',serif; font-style:italic; font-weight:700; font-size:22px; color:#f7f1e6;">RARE Club</td></tr>
      <tr><td style="padding:30px 32px; font-family:Arial,Helvetica,sans-serif; font-size:14px; line-height:1.65; color:#1a020b;">${contenu}</td></tr>
    </table></body></html>`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.RESEND_FROM || 'RARE Club <billets@rareclub.fr>', to: [to], subject, html }),
  });
  if (!res.ok) throw new Error('Resend error: ' + res.status + ' ' + (await res.text()));
}

export const NOTIFY_EMAIL = 'contact.rareclub@gmail.com';

// Appelé par stripe-webhook.js quand un abonnement vient d'être souscrit (payé, ou carte enregistrée avant le 12 janvier).
export async function abonnementPaye(env, session) {
  await ready(env.DB);
  const m = session.metadata || {};
  const deja = await env.DB.prepare("SELECT id FROM abonnements WHERE stripe_session_id = ? AND status != 'pending'").bind(session.id).first();
  if (deja) return;
  const maj = await env.DB.prepare(
    "UPDATE abonnements SET status = 'active', stripe_session_id = ?, stripe_customer_id = ?, stripe_subscription_id = ? WHERE id = ? AND status = 'pending'"
  ).bind(session.id, session.customer, session.subscription, m.id).run();
  if (!maj.meta.changes) {
    // Réservation introuvable, mais la personne a payé : on enregistre quand même son abonnement.
    await env.DB.prepare(
      `INSERT INTO abonnements (id, prenom, nom, email, tel, source, status, stripe_session_id, stripe_customer_id, stripe_subscription_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
    ).bind(crypto.randomUUID().slice(0, 8).toUpperCase(), m.prenom, m.nom, m.email, m.tel || null, m.source || null, session.id, session.customer, session.subscription, new Date().toISOString()).run();
  }
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM abonnements WHERE status = 'active'").first();
  // Un email raté ne doit pas faire échouer la confirmation de paiement.
  await Promise.allSettled([
    envoyer(env, m.email, 'Bienvenue parmi Les Rares — ton abonnement RARE Club',
      `<p style="font-family:Georgia,serif; font-style:italic; font-size:21px; margin:0 0 14px;">Bienvenue parmi Les Rares, ${esc(m.prenom)} !</p>
       <p>${avantDebut() ? `Ton abonnement commence le mardi 12 janvier. Tu n'as rien payé aujourd'hui : les premiers ${ABO.price} € seront débités le 12 janvier, puis chaque mois.` : `Ton abonnement est actif : ${ABO.price} € par mois.`} C'est sans engagement, et ta place est réservée à 4 soirées RARE Club par mois.</p>
       <p>On t'écrit avant chaque soirée avec le nom de l'invité·e et l'adresse. Si tu ne peux pas venir, préviens-nous 48 h avant en répondant à contact.rareclub@gmail.com.</p>
       <p>Pour changer de carte ou résilier, à tout moment : <a href="https://rareclub.fr/abonnement#gerer" style="color:#5c0e24;">rareclub.fr/abonnement</a></p>`),
    envoyer(env, NOTIFY_EMAIL, `Nouvel abonnement (${n}/${ABO.capacity}) — ${m.prenom} ${m.nom}`,
      `<p><strong>${esc(m.prenom)} ${esc(m.nom)}</strong> vient de s'abonner.</p>
       <p>Email : ${esc(m.email)}<br>Téléphone : ${esc(m.tel || '—')}<br>Connu via : ${esc(m.source || '—')}</p>
       <p>À faire : ajoute sa place à chaque soirée dans l'admin billetterie.</p>`),
  ]);
}

// Appelé par stripe-webhook.js quand un abonnement est terminé : la place se libère.
export async function abonnementTermine(env, sub) {
  await ready(env.DB);
  const a = await env.DB.prepare(
    "UPDATE abonnements SET status = 'ended', ended_at = ? WHERE stripe_subscription_id = ? AND status = 'active' RETURNING prenom, nom, email"
  ).bind(new Date().toISOString(), sub.id).first();
  if (!a) return;
  await Promise.allSettled([
    envoyer(env, NOTIFY_EMAIL, `Abonnement terminé — ${a.prenom} ${a.nom}`,
      `<p>L'abonnement de <strong>${esc(a.prenom)} ${esc(a.nom)}</strong> (${esc(a.email)}) est terminé. Une place se libère.</p>
       <p>À faire : retire ses places des prochaines soirées dans l'admin billetterie.</p>`),
  ]);
}

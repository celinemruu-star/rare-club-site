// Cloudflare Pages Function — /api/abonnement
// GET : dit seulement si c'est complet, jamais combien de places il reste. POST : réserve une place et ouvre la page de paiement Stripe (39 € par mois, premier paiement le 12 janvier 2027 au plus tôt).

import { CHECKOUT_MINUTES, holdCutoff, newId } from '../lib/billetterie.js';
import { ABO, avantDebut, DEBUT, json, ready, reserver, restantes, stripe } from '../lib/abonnement.js';

export async function onRequestGet({ env }) {
  await ready(env.DB);
  return json({ complet: (await restantes(env.DB)) === 0 });
}

export async function onRequestPost({ request, env }) {
  let data;
  try { data = await request.json(); } catch (e) { return json({ error: 'invalid_json' }, 400); }

  const champ = (k, max) => String(data[k] || '').trim().slice(0, max);
  const a = { id: newId(), prenom: champ('prenom', 80), nom: champ('nom', 80), email: champ('email', 200).toLowerCase(), tel: champ('tel', 40), source: champ('source', 100) };
  if (!a.prenom || !a.nom || !/^\S+@\S+\.\S+$/.test(a.email)) return json({ error: 'missing_fields' }, 400);
  if (data.accord !== true) return json({ error: 'accord' }, 400);

  const db = env.DB;
  await ready(db);
  await db.prepare("DELETE FROM abonnements WHERE status = 'pending' AND created_at <= ?").bind(holdCutoff()).run();
  if (await db.prepare("SELECT id FROM abonnements WHERE email = ? AND status = 'active'").bind(a.email).first()) return json({ error: 'deja_abonne' }, 409);

  // Si la personne recommence, on ferme sa page de paiement précédente et on libère la place.
  const avant = await db.prepare("SELECT id, stripe_session_id FROM abonnements WHERE email = ? AND status = 'pending' AND stripe_session_id IS NOT NULL").bind(a.email).all();
  for (const p of avant.results || []) {
    const res = await stripe(env, '/checkout/sessions/' + p.stripe_session_id + '/expire', '');
    if (res.ok) await db.prepare("DELETE FROM abonnements WHERE id = ? AND status = 'pending'").bind(p.id).run();
    // Stripe refuse : elle vient peut-être de payer. On n'ouvre pas un second abonnement.
    else return json({ error: 'paiement_en_cours' }, 409);
  }

  if (!(await reserver(db, a))) return json({ error: 'complet' }, 409);

  const origin = new URL(request.url).origin;
  const p = new URLSearchParams({
    mode: 'subscription',
    locale: 'fr',
    expires_at: String(Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60),
    'allowed_payment_method_types[0]': 'card',
    customer_email: a.email,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'eur',
    'line_items[0][price_data][unit_amount]': String(ABO.price * 100),
    'line_items[0][price_data][recurring][interval]': 'month',
    'line_items[0][price_data][product_data][name]': ABO.label,
    success_url: origin + '/abonnement?merci=1',
    cancel_url: origin + '/abonnement',
    'metadata[type]': 'abonnement',
    'subscription_data[metadata][type]': 'abonnement',
  });
  if (avantDebut()) {
    p.append('subscription_data[billing_cycle_anchor]', String(DEBUT / 1000));
    p.append('subscription_data[proration_behavior]', 'none');
    p.append('custom_text[submit][message]', `Tu ne paies rien aujourd'hui. Premier paiement de ${ABO.price} € le 12 janvier 2027, puis chaque mois.`);
  }
  for (const k of ['id', 'prenom', 'nom', 'email', 'tel', 'source']) p.append(`metadata[${k}]`, a[k]);

  try {
    const res = await stripe(env, '/checkout/sessions', p);
    if (!res.ok) throw new Error(await res.text());
    const session = await res.json();
    await db.prepare('UPDATE abonnements SET stripe_session_id = ? WHERE id = ?').bind(session.id, a.id).run();
    return json({ url: session.url });
  } catch (err) {
    console.error('Stripe', err);
    await db.prepare("DELETE FROM abonnements WHERE id = ? AND status = 'pending'").bind(a.id).run();
    return json({ error: 'stripe_error' }, 500);
  }
}

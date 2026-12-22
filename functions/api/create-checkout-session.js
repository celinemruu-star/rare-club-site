// Cloudflare Pages Function — POST /api/create-checkout-session
// Réserve la place, puis crée une session de paiement Stripe à la volée,
// sans qu'un produit Stripe n'ait besoin d'être pré-créé dans le dashboard.

import { EVENTS, CHECKOUT_MINUTES, holdCutoff, insertIfRoom, newId, json } from '../lib/billetterie.js';

export async function onRequestPost(context) {
  const { request, env } = context;

  let data;
  try {
    data = await request.json();
  } catch (e) {
    return json({ error: 'invalid_json' }, 400);
  }

  const event = String(data.event || '');
  const prenom = String(data.prenom || '').trim();
  const nom = String(data.nom || '').trim();
  const email = String(data.email || '').trim();
  const tel = String(data.tel || '').trim().slice(0, 40);
  const source = String(data.source || '').trim().slice(0, 100);
  const optionType = String(data.optionType || '');

  if (!Object.hasOwn(EVENTS, event)) return json({ error: 'event_unknown' }, 400);
  if (!prenom || !nom || !email) return json({ error: 'missing_fields' }, 400);
  const ev = EVENTS[event];
  if (!Object.hasOwn(ev.options, optionType)) return json({ error: 'missing_option' }, 400);
  // Le prix et le libellé viennent du serveur, jamais de la page du visiteur.
  const option = ev.options[optionType];

  await env.DB.prepare("DELETE FROM billets WHERE status = 'pending' AND created_at <= ?").bind(holdCutoff()).run();
  await releasePreviousAttempts(env, event, email);

  const id = newId();
  const reserved = await insertIfRoom(env.DB, {
    id, event, prenom, nom, email, tel, source, optionType,
    optionLabel: option.label,
    quantity: option.places,
    amountCents: option.price * 100,
    status: 'pending',
  });
  if (!reserved) return json({ error: 'complet' }, 409);

  const origin = new URL(request.url).origin;

  const params = new URLSearchParams();
  params.append('mode', 'payment');
  params.append('expires_at', String(Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60));
  // Carte bancaire, Apple Pay et Google Pay seulement : le paiement est confirmé tout de suite,
  // donc le billet n'est jamais envoyé avant d'avoir reçu l'argent.
  params.append('allowed_payment_method_types[0]', 'card');
  params.append('customer_email', email);
  params.append('line_items[0][quantity]', '1');
  params.append('line_items[0][price_data][currency]', 'eur');
  params.append('line_items[0][price_data][unit_amount]', String(option.price * 100));
  params.append('line_items[0][price_data][product_data][name]', option.label + ' — ' + ev.title);
  params.append('success_url', origin + '/billet-confirme.html?session_id={CHECKOUT_SESSION_ID}');
  params.append('cancel_url', origin + '/billetterie-' + event + '.html');
  params.append('metadata[event]', event);
  params.append('metadata[optionType]', optionType);
  params.append('metadata[optionLabel]', option.label);
  params.append('metadata[prenom]', prenom);
  params.append('metadata[nom]', nom);
  params.append('metadata[email]', email);
  params.append('metadata[tel]', tel);
  params.append('metadata[source]', source);

  let session;
  try {
    const res = await stripe(env, '/checkout/sessions', params);
    if (!res.ok) throw new Error(await res.text());
    session = await res.json();
  } catch (err) {
    console.error('Stripe', err);
    await env.DB.prepare("DELETE FROM billets WHERE id = ? AND status = 'pending'").bind(id).run();
    return json({ error: 'stripe_error' }, 500);
  }

  await env.DB.prepare('UPDATE billets SET stripe_session_id = ? WHERE id = ?').bind(session.id, id).run();
  return json({ url: session.url });
}

// Si la même personne recommence son achat, on ferme sa page de paiement précédente et on
// libère la place. Si Stripe refuse (elle vient de payer), la place reste prise.
async function releasePreviousAttempts(env, event, email) {
  const previous = await env.DB.prepare(
    "SELECT id, stripe_session_id FROM billets WHERE event_slug = ? AND email = ? AND status = 'pending' AND stripe_session_id IS NOT NULL"
  ).bind(event, email).all();
  for (const row of previous.results || []) {
    const res = await stripe(env, '/checkout/sessions/' + row.stripe_session_id + '/expire', '');
    if (res.ok) {
      await env.DB.prepare("DELETE FROM billets WHERE id = ? AND status = 'pending'").bind(row.id).run();
    }
  }
}

function stripe(env, path, body) {
  return fetch('https://api.stripe.com/v1' + path, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });
}

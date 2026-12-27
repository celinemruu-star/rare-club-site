// Cloudflare Pages Function — /api/abonnement-gerer
// POST { email } : envoie à l'abonné·e un lien personnel, valable 24 h, pour changer de carte ou résilier.
// GET ?c=&e=&s= : le lien de l'email. Vérifie la signature puis ouvre l'espace client Stripe.

import { envoyer, json, ready, stripe } from '../lib/abonnement.js';

export async function onRequestPost({ request, env }) {
  let data;
  try { data = await request.json(); } catch (e) { return json({ error: 'invalid_json' }, 400); }
  const email = String(data.email || '').trim().toLowerCase();
  await ready(env.DB);
  const a = await env.DB.prepare("SELECT prenom, stripe_customer_id AS c FROM abonnements WHERE email = ? AND status = 'active'").bind(email).first();
  if (a && a.c) {
    const fin = String(Date.now() + 24 * 3600 * 1000);
    const lien = new URL(request.url).origin + '/api/abonnement-gerer?' + new URLSearchParams({ c: a.c, e: fin, s: await signer(env, a.c + '.' + fin) });
    try {
      await envoyer(env, email, 'Gérer ton abonnement RARE Club',
        `<p>Voici ton lien personnel pour changer de carte ou résilier ton abonnement. Il est valable 24 h.</p>
         <p style="text-align:center; margin:26px 0;"><a href="${lien.replace(/&/g, '&amp;')}" style="background:#1a020b; color:#f7f1e6; text-decoration:none; border-radius:999px; padding:14px 26px; font-weight:bold;">Gérer ou résilier</a></p>`);
    } catch (err) {
      console.error('Resend', err);
      return json({ error: 'email' }, 500);
    }
  }
  // Même réponse dans tous les cas : on ne dit pas qui est abonné.
  return json({ ok: true });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const c = url.searchParams.get('c') || '', e = url.searchParams.get('e') || '', s = url.searchParams.get('s') || '';
  if (!(Number(e) > Date.now()) || s !== (await signer(env, c + '.' + e))) return Response.redirect(url.origin + '/abonnement?lien=expire#gerer', 302);
  const res = await stripe(env, '/billing_portal/sessions', new URLSearchParams({ customer: c, return_url: url.origin + '/abonnement' }));
  if (!res.ok) {
    console.error('Stripe', await res.text());
    return Response.redirect(url.origin + '/abonnement?lien=erreur#gerer', 302);
  }
  return Response.redirect((await res.json()).url, 303);
}

async function signer(env, texte) {
  if (!env.STRIPE_WEBHOOK_SECRET) throw new Error('STRIPE_WEBHOOK_SECRET manquant');
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(env.STRIPE_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode('abonnement-gerer:' + texte));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

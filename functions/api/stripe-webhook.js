// Cloudflare Pages Function — POST /api/stripe-webhook
// Reçoit la confirmation de paiement de Stripe, enregistre le billet dans D1,
// et envoie le billet (QR code) par email via Resend.

import { abonnementPaye, abonnementTermine } from '../lib/abonnement.js';

const EVENT_INFO = {
  'evenement-1': {
    title: "Comment explore-t-on la vie extraterrestre ?",
    date: 'Mardi 12 janvier 2027 · 19h30',
    lieu: 'Washbar, Bordeaux',
  },
  'evenement-2': {
    title: "Comment les profilers du FBI entrent dans la tête d'un tueur ?",
    date: 'Mardi 19 janvier 2027 · 19h30',
    lieu: 'Bordeaux — adresse communiquée par email dans les prochains jours',
  },
  'evenement-3': {
    title: "Quelqu'un qui a vu ce qu'on ne voit jamais.",
    date: 'Mardi 26 janvier 2027 · 19h30',
    lieu: 'Bordeaux — adresse communiquée par email',
  },
};

export async function onRequestPost(context) {
  const { request, env } = context;

  const payload = await request.text();
  const signatureHeader = request.headers.get('stripe-signature') || '';

  const valid = await verifyStripeSignature(payload, signatureHeader, env.STRIPE_WEBHOOK_SECRET);
  if (!valid) return new Response('invalid signature', { status: 400 });

  let stripeEvent;
  try {
    stripeEvent = JSON.parse(payload);
  } catch (e) {
    return new Response('invalid json', { status: 400 });
  }

  if (stripeEvent.type === 'customer.subscription.deleted') {
    await abonnementTermine(env, stripeEvent.data.object);
    return new Response('ok', { status: 200 });
  }

  if (stripeEvent.type !== 'checkout.session.completed') {
    return new Response('ignored', { status: 200 });
  }

  const session = stripeEvent.data.object;
  const meta = session.metadata || {};

  // Un abonnement n'est pas un billet de soirée : il a son propre enregistrement.
  if (session.mode === 'subscription') {
    if (meta.type === 'abonnement') await abonnementPaye(env, session);
    return new Response('ok', { status: 200 });
  }

  const event = meta.event;
  const optionType = meta.optionType;
  const optionLabel = meta.optionLabel;
  const prenom = meta.prenom;
  const nom = meta.nom;
  const email = meta.email;
  const tel = meta.tel || '';
  const source = meta.source || '';
  const amountCents = session.amount_total;

  const quantity = optionType === 'duo' ? 2 : 1;
  let id;

  // La place a été réservée au moment du paiement : on la confirme.
  const held = await env.DB.prepare(
    "UPDATE billets SET status = 'paid', amount_cents = ? WHERE stripe_session_id = ? AND status = 'pending' RETURNING id"
  ).bind(amountCents, session.id).first();

  if (held) {
    id = held.id;
  } else {
    // Idempotence : si ce paiement a déjà été traité (Stripe peut renvoyer le même
    // événement plusieurs fois), on ne recrée pas de billet ni ne renvoie d'email.
    const existing = await env.DB.prepare('SELECT id FROM billets WHERE stripe_session_id = ?')
      .bind(session.id)
      .first();
    if (existing) return new Response('already processed', { status: 200 });

    // Réservation expirée ou introuvable, mais la personne a payé : on enregistre quand même son billet.
    id = crypto.randomUUID().slice(0, 8).toUpperCase();
    await env.DB.prepare(
      `INSERT INTO billets (id, event_slug, prenom, nom, email, option_type, option_label, quantity, amount_cents, stripe_session_id, status, checked_in, created_at, tel, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', 0, ?, ?, ?)`
    ).bind(id, event, prenom, nom, email, optionType, optionLabel, quantity, amountCents, session.id, new Date().toISOString(), tel || null, source || null).run();
  }

  try {
    await sendPaidTicketEmail(env, { id, prenom, nom, email, event, optionType, optionLabel, quantity });
  } catch (err) {
    // Le billet est déjà enregistré même si l'email échoue — pas d'échec du webhook
    // pour éviter que Stripe ne renvoie l'événement en boucle.
  }

  try {
    await notifyRareClub(env, { id, prenom, nom, email, tel, source, event, optionType, optionLabel, quantity, amountCents });
  } catch (err) {
    // Idem : une notif ratée ne doit pas faire échouer le webhook.
  }

  return new Response('ok', { status: 200 });
}

const NOTIFY_EMAIL = 'contact.rareclub@gmail.com';

async function notifyRareClub(env, { id, prenom, nom, email, tel, source, event, optionType, optionLabel, quantity, amountCents }) {
  const ev = EVENT_INFO[event];
  const html = `
    <!doctype html>
    <html>
    <body style="font-family:Arial,Helvetica,sans-serif; font-size:14px; color:#1a020b; padding:20px;">
      <h2 style="font-family:Georgia,serif;">Nouveau billet payé</h2>
      <p><strong>Soirée :</strong> ${escapeHtml(ev ? ev.title : event)}</p>
      <p>
        <strong>Prénom :</strong> ${escapeHtml(prenom)}<br>
        <strong>Nom :</strong> ${escapeHtml(nom)}<br>
        <strong>Email :</strong> ${escapeHtml(email)}<br>
        <strong>Téléphone :</strong> ${escapeHtml(tel || '—')}<br>
        <strong>Connu via :</strong> ${escapeHtml(source || '—')}<br>
        <strong>Option :</strong> ${escapeHtml(optionLabel)} (${escapeHtml(optionType)}, ${quantity} place${quantity > 1 ? 's' : ''})<br>
        <strong>Montant :</strong> ${(amountCents / 100).toFixed(2)}€
      </p>
      <p style="color:#6b6457; font-size:12px;">N° billet ${id}</p>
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
      subject: 'Nouveau billet payé — ' + (ev ? ev.title : event),
      html,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error('Resend error: ' + res.status + ' ' + text);
  }
}

async function sendPaidTicketEmail(env, { id, prenom, nom, email, event, optionType, optionLabel, quantity }) {
  const ev = EVENT_INFO[event];

  const qrData = 'RARECLUB:' + event + ':' + id;
  const qrUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=' + encodeURIComponent(qrData);
  const qrRes = await fetch(qrUrl);
  const qrBuffer = await qrRes.arrayBuffer();
  const qrBase64 = arrayBufferToBase64(qrBuffer);

  const packNote = (optionType === 'pack3' || optionType === 'pack5')
    ? `<p style="font-family:Arial,Helvetica,sans-serif; font-size:12px; color:#6b6457; margin:14px 0 0; line-height:1.6;">
         Ton pack est valable 6 mois pour ${optionType === 'pack3' ? '3' : '5'} soirées. Pour réserver tes prochaines places, utilise l'onglet « J'ai déjà un pack » sur la page billetterie de chaque soirée.
       </p>`
    : '';

  const html = `
    <!doctype html>
    <html>
    <body style="margin:0; padding:32px 16px; background:#e9e4d8; font-family:Georgia,'Times New Roman',serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px; margin:0 auto; background:#ffffff; border-radius:14px; overflow:hidden; border:1px solid #e4ddcf;">

      <tr>
        <td style="background:#1a020b; padding:28px 32px; text-align:center;">
          <div style="font-family:Georgia,'Times New Roman',serif; font-style:italic; font-weight:700; font-size:22px; color:#f7f1e6; letter-spacing:0.01em;">RARE Club</div>
        </td>
      </tr>

      <tr>
        <td style="padding:34px 32px 24px; text-align:center;">
          <div style="display:inline-block; font-family:'Courier New',monospace; font-size:10.5px; letter-spacing:0.14em; text-transform:uppercase; color:#1a020b; background:#d9b872; border-radius:999px; padding:5px 14px; margin-bottom:18px;">
            Paiement confirmé
          </div>
          <h1 style="font-family:Georgia,'Times New Roman',serif; font-style:italic; font-weight:700; font-size:21px; color:#1a020b; margin:0 0 8px; line-height:1.3;">
            C'est réservé, ${escapeHtml(prenom)} !
          </h1>
          <p style="font-family:Arial,Helvetica,sans-serif; font-size:13.5px; color:#6b6457; margin:0; line-height:1.6;">
            ${escapeHtml(optionLabel)} pour :
          </p>
        </td>
      </tr>

      <tr>
        <td style="padding:0 32px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf8f2; border:1px solid #e4ddcf; border-radius:10px;">
            <tr>
              <td style="padding:20px 22px;">
                <p style="font-family:Georgia,'Times New Roman',serif; font-style:italic; font-size:16.5px; color:#1a020b; margin:0 0 10px; line-height:1.35;">
                  ${escapeHtml(ev.title)}
                </p>
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="font-family:'Courier New',monospace; font-size:11.5px; color:#1a020b; padding-bottom:5px;">📅&nbsp; ${escapeHtml(ev.date)}</td>
                  </tr>
                  <tr>
                    <td style="font-family:'Courier New',monospace; font-size:11.5px; color:#1a020b;">📍&nbsp; ${escapeHtml(ev.lieu)}</td>
                  </tr>
                </table>
                ${packNote}
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <tr>
        <td style="padding:28px 32px; text-align:center;">
          <p style="font-family:Arial,Helvetica,sans-serif; font-size:12px; color:#6b6457; margin:0 0 16px;">
            Présente ce billet à l'entrée — sur ton téléphone ou imprimé. ${quantity > 1 ? `Valable pour ${quantity} personnes.` : ''}
          </p>
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto; border:1px solid #e4ddcf; border-radius:12px;">
            <tr>
              <td style="padding:16px;">
                <img src="cid:qr-ticket" width="200" height="200" alt="QR code billet" style="display:block; border-radius:6px;">
              </td>
            </tr>
          </table>
          <p style="font-family:'Courier New',monospace; font-size:11px; letter-spacing:0.08em; color:#a39c8c; margin:16px 0 0;">
            N° BILLET&nbsp; ${id}
          </p>
        </td>
      </tr>

      <tr>
        <td style="padding:24px 32px 30px; border-top:1px solid #e4ddcf; text-align:center;">
          <p style="font-family:Arial,Helvetica,sans-serif; font-size:11.5px; color:#a39c8c; margin:0; line-height:1.6;">
            À bientôt,<br>
            <span style="font-family:Georgia,'Times New Roman',serif; font-style:italic; color:#1a020b; font-size:13px;">RARE Club</span><br>
            Bordeaux
          </p>
        </td>
      </tr>

    </table>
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
      to: [email],
      subject: 'Ton billet RARE Club — ' + ev.title,
      html,
      attachments: [{ filename: 'billet-rare-club.png', content: qrBase64, content_id: 'qr-ticket' }],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error('Resend error: ' + res.status + ' ' + text);
  }
}

// Vérifie la signature Stripe (en-tête "Stripe-Signature") avec Web Crypto,
// pour s'assurer que l'appel vient bien de Stripe et pas d'un tiers.
async function verifyStripeSignature(payload, signatureHeader, secret) {
  if (!secret || !signatureHeader) return false;

  const parts = {};
  signatureHeader.split(',').forEach((part) => {
    const [k, v] = part.split('=');
    parts[k] = v;
  });
  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature) return false;

  const signedPayload = timestamp + '.' + payload;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedPayload));
  const expected = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return expected === signature;
}

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

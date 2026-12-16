// Cloudflare Pages Function — POST /api/inscription-gratuite
// Gère l'inscription à une soirée gratuite : vérifie la capacité, enregistre
// dans D1, envoie un billet (QR code) par email via Resend si une place est
// disponible, sinon place en liste d'attente.

// Capacité par soirée gratuite. Ajoute une ligne ici pour une future soirée gratuite.
const CAPACITIES = {
  'franck-selsis': 40,
};

const EVENTS = {
  'franck-selsis': {
    title: "Quelles sont les dernières découvertes dans l'espace ?",
    date: 'Mardi 12 janvier 2027 · 19h00',
    lieu: 'Chartrons, Bordeaux — adresse communiquée par email',
  },
};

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
  const telephone = (data.telephone || '').trim();

  const capacity = CAPACITIES[event];
  if (!capacity) return json({ error: 'event_unknown' }, 400);
  if (!prenom || !nom || !email) return json({ error: 'missing_fields' }, 400);

  const id = crypto.randomUUID().slice(0, 8).toUpperCase();
  const now = new Date().toISOString();

  const countRow = await env.DB.prepare(
    "SELECT COUNT(*) as c FROM inscriptions WHERE event_slug = ? AND status = 'confirmed'"
  ).bind(event).first();
  const current = countRow ? countRow.c : 0;

  let status = current < capacity ? 'confirmed' : 'waitlist';

  await env.DB.prepare(
    `INSERT INTO inscriptions (id, event_slug, prenom, nom, email, telephone, status, checked_in, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).bind(id, event, prenom, nom, email, telephone, status, now).run();

  // Filet de sécurité en cas de double clic / arrivées simultanées : si on dépasse
  // la capacité malgré la vérification initiale, on repasse la dernière place en liste d'attente.
  if (status === 'confirmed') {
    const recheck = await env.DB.prepare(
      "SELECT COUNT(*) as c FROM inscriptions WHERE event_slug = ? AND status = 'confirmed'"
    ).bind(event).first();
    if (recheck.c > capacity) {
      await env.DB.prepare("UPDATE inscriptions SET status = 'waitlist' WHERE id = ?").bind(id).run();
      status = 'waitlist';
    }
  }

  if (status === 'confirmed') {
    try {
      await sendTicketEmail(env, { id, prenom, nom, email, event });
    } catch (err) {
      // L'inscription est déjà enregistrée même si l'email échoue — on le signale pour pouvoir
      // le renvoyer manuellement depuis la page admin plutôt que de faire échouer l'inscription.
      return json({ status, id, emailError: true });
    }
  }

  try {
    await notifyRareClub(env, { id, prenom, nom, email, telephone, event, status });
  } catch (err) {
    // Une notif ratée ne doit pas faire échouer l'inscription.
  }

  return json({ status, id });
}

const NOTIFY_EMAIL = 'contact.rareclub@gmail.com';

async function notifyRareClub(env, { id, prenom, nom, email, telephone, event, status }) {
  const ev = EVENTS[event];
  const html = `
    <!doctype html>
    <html>
    <body style="font-family:Arial,Helvetica,sans-serif; font-size:14px; color:#1a020b; padding:20px;">
      <h2 style="font-family:Georgia,serif;">${status === 'waitlist' ? 'Nouvelle inscription en liste d\'attente (soirée gratuite)' : 'Nouvelle inscription gratuite'}</h2>
      <p><strong>Soirée :</strong> ${escapeHtml(ev ? ev.title : event)}</p>
      <p>
        <strong>Prénom :</strong> ${escapeHtml(prenom)}<br>
        <strong>Nom :</strong> ${escapeHtml(nom)}<br>
        <strong>Email :</strong> ${escapeHtml(email)}<br>
        <strong>Téléphone :</strong> ${escapeHtml(telephone || '—')}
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
      subject: (status === 'waitlist' ? 'Liste d\'attente — ' : 'Nouvelle inscription — ') + (ev ? ev.title : event),
      html,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error('Resend error: ' + res.status + ' ' + text);
  }
}

async function sendTicketEmail(env, { id, prenom, nom, email, event }) {
  const ev = EVENTS[event];

  const qrData = 'RARECLUB:' + event + ':' + id;
  const qrUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=' + encodeURIComponent(qrData);
  const qrRes = await fetch(qrUrl);
  const qrBuffer = await qrRes.arrayBuffer();
  const qrBase64 = arrayBufferToBase64(qrBuffer);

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
            Soirée exceptionnellement gratuite
          </div>
          <h1 style="font-family:Georgia,'Times New Roman',serif; font-style:italic; font-weight:700; font-size:21px; color:#1a020b; margin:0 0 8px; line-height:1.3;">
            C'est réservé, ${escapeHtml(prenom)} !
          </h1>
          <p style="font-family:Arial,Helvetica,sans-serif; font-size:13.5px; color:#6b6457; margin:0; line-height:1.6;">
            Ta place est confirmée pour :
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
                <p style="font-family:Arial,Helvetica,sans-serif; font-size:12.5px; color:#6b6457; margin:0 0 14px; line-height:1.6;">
                  Avec Franck Selsis — Directeur de recherche CNRS, spécialiste des exoplanètes.
                </p>
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="font-family:'Courier New',monospace; font-size:11.5px; color:#1a020b; padding-bottom:5px;">📅&nbsp; ${escapeHtml(ev.date)}</td>
                  </tr>
                  <tr>
                    <td style="font-family:'Courier New',monospace; font-size:11.5px; color:#1a020b;">📍&nbsp; ${escapeHtml(ev.lieu)}</td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <tr>
        <td style="padding:28px 32px; text-align:center;">
          <p style="font-family:Arial,Helvetica,sans-serif; font-size:12px; color:#6b6457; margin:0 0 16px;">
            Présente ce billet à l'entrée — sur ton téléphone ou imprimé.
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

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

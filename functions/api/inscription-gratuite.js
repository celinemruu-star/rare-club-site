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
    date: 'Mardi 3 novembre 2026 · 19h00',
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
    'SELECT COUNT(*) as c FROM inscriptions WHERE event_slug = ? AND status = "confirmed"'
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
      'SELECT COUNT(*) as c FROM inscriptions WHERE event_slug = ? AND status = "confirmed"'
    ).bind(event).first();
    if (recheck.c > capacity) {
      await env.DB.prepare('UPDATE inscriptions SET status = "waitlist" WHERE id = ?').bind(id).run();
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

  return json({ status, id });
}

async function sendTicketEmail(env, { id, prenom, nom, email, event }) {
  const ev = EVENTS[event];

  const qrData = 'RARECLUB:' + event + ':' + id;
  const qrUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=' + encodeURIComponent(qrData);
  const qrRes = await fetch(qrUrl);
  const qrBuffer = await qrRes.arrayBuffer();
  const qrBase64 = arrayBufferToBase64(qrBuffer);

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif; max-width:480px; margin:0 auto; color:#1a020b;">
      <h1 style="font-size:20px; margin-bottom:6px;">C'est confirmé, ${escapeHtml(prenom)} !</h1>
      <p>Ta place pour <strong>${escapeHtml(ev.title)}</strong> est réservée.</p>
      <p style="background:#f4efe6; padding:10px 14px; border-radius:8px; display:inline-block;">
        Cette soirée est <strong>exceptionnellement gratuite</strong>.
      </p>
      <p><strong>${escapeHtml(ev.date)}</strong><br>${escapeHtml(ev.lieu)}</p>
      <p>Ton billet (QR code) est en pièce jointe — présente-le à l'entrée, sur ton téléphone ou imprimé.</p>
      <p style="font-size:12px; color:#888;">Numéro de billet : ${id}</p>
      <p style="font-size:12px; color:#888;">À bientôt,<br>RARE Club</p>
    </div>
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
      attachments: [{ filename: 'billet-rare-club.png', content: qrBase64 }],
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

// Cloudflare Pages Function — GET /api/admin-billets?event=evenement-1&key=XXXX
// Renvoie, pour une soirée payante : la capacité, le nombre de places vendues,
// la liste des billets, et la liste d'attente associée.
// Protégé par une clé secrète (variable d'environnement ADMIN_KEY).

const EVENT_CAPACITY = {
  'evenement-1': 60,
  'evenement-2': 60,
  'evenement-3': 40,
};

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get('key');

  if (!env.ADMIN_KEY || key !== env.ADMIN_KEY) {
    return json({ error: 'unauthorized' }, 401);
  }

  const event = url.searchParams.get('event');
  if (!event) return json({ error: 'missing_event' }, 400);

  const billets = await env.DB.prepare(
    `SELECT id, prenom, nom, email, option_type, option_label, quantity, amount_cents, status, checked_in, created_at
     FROM billets WHERE event_slug = ? ORDER BY created_at ASC`
  ).bind(event).all();

  const waitlist = await env.DB.prepare(
    `SELECT id, prenom, nom, email, tel, source, created_at
     FROM liste_attente_billets WHERE event_slug = ? ORDER BY created_at ASC`
  ).bind(event).all();

  const sold = (billets.results || []).reduce(function (sum, b) {
    if (b.status === 'paid' && (b.option_type === 'single' || b.option_type === 'duo')) {
      return sum + b.quantity;
    }
    return sum;
  }, 0);

  return json({
    capacity: EVENT_CAPACITY[event] || null,
    sold: sold,
    billets: billets.results || [],
    waitlist: waitlist.results || [],
  });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

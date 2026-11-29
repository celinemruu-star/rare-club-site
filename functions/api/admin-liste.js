// Cloudflare Pages Function — GET /api/admin-liste?event=franck-selsis&key=XXXX
// Renvoie la liste des inscrits pour la page de contrôle à l'entrée.
// Protégé par une clé secrète (variable d'environnement ADMIN_KEY).

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get('key');

  if (!env.ADMIN_KEY || key !== env.ADMIN_KEY) {
    return json({ error: 'unauthorized' }, 401);
  }

  const event = url.searchParams.get('event');
  if (!event) return json({ error: 'missing_event' }, 400);

  const rows = await env.DB.prepare(
    `SELECT id, prenom, nom, email, telephone, status, checked_in, created_at
     FROM inscriptions WHERE event_slug = ? ORDER BY created_at ASC`
  ).bind(event).all();

  return json({ results: rows.results });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

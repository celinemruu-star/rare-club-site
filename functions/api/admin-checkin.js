// Cloudflare Pages Function — POST /api/admin-checkin
// Body: { key, id, checked_in } — marque un inscrit présent / non présent à l'entrée.

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: 'invalid_json' }, 400);
  }

  if (!env.ADMIN_KEY || body.key !== env.ADMIN_KEY) {
    return json({ error: 'unauthorized' }, 401);
  }
  if (!body.id) return json({ error: 'missing_id' }, 400);

  const table = body.table === 'billets' ? 'billets' : 'inscriptions';

  await env.DB.prepare('UPDATE ' + table + ' SET checked_in = ? WHERE id = ?')
    .bind(body.checked_in ? 1 : 0, body.id)
    .run();

  return json({ ok: true });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

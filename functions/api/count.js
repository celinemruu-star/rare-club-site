// Cloudflare Pages Function — GET /api/count?event=franck-selsis
// Renvoie le nombre d'inscrits confirmés et si la soirée est complète.

const CAPACITIES = {
  'franck-selsis': 40,
};

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const event = url.searchParams.get('event');

  const capacity = CAPACITIES[event];
  if (!capacity) {
    return new Response(JSON.stringify({ error: 'event_unknown' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const row = await env.DB.prepare(
    "SELECT COUNT(*) as c FROM inscriptions WHERE event_slug = ? AND status = 'confirmed'"
  ).bind(event).first();
  const count = row ? row.c : 0;

  return new Response(JSON.stringify({ count, capacity, full: count >= capacity }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

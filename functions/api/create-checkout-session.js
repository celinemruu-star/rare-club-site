// Cloudflare Pages Function — POST /api/create-checkout-session
// Crée une session de paiement Stripe à la volée pour un événement/option donné,
// sans qu'un produit Stripe n'ait besoin d'être pré-créé dans le dashboard.

const EVENT_TITLES = {
  'evenement-1': "Quelles sont les dernières découvertes dans l'espace ?",
  'evenement-3': "Quelqu'un qui a vu ce qu'on ne voit jamais.",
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
  const optionType = data.optionType;
  const optionLabel = (data.optionLabel || '').trim();
  const priceEuros = Number(data.price);

  const eventTitle = EVENT_TITLES[event];
  if (!eventTitle) return json({ error: 'event_unknown' }, 400);
  if (!prenom || !nom || !email) return json({ error: 'missing_fields' }, 400);
  if (!optionType || !optionLabel || !priceEuros || priceEuros <= 0) {
    return json({ error: 'missing_option' }, 400);
  }

  const origin = new URL(request.url).origin;
  const amountCents = Math.round(priceEuros * 100);

  const params = new URLSearchParams();
  params.append('mode', 'payment');
  params.append('customer_email', email);
  params.append('line_items[0][quantity]', '1');
  params.append('line_items[0][price_data][currency]', 'eur');
  params.append('line_items[0][price_data][unit_amount]', String(amountCents));
  params.append('line_items[0][price_data][product_data][name]', optionLabel + ' — ' + eventTitle);
  params.append('success_url', origin + '/billet-confirme.html?session_id={CHECKOUT_SESSION_ID}');
  params.append('cancel_url', origin + (event === 'evenement-3' ? '/billetterie-evenement-3.html' : '/billetterie.html'));
  params.append('metadata[event]', event);
  params.append('metadata[optionType]', optionType);
  params.append('metadata[optionLabel]', optionLabel);
  params.append('metadata[prenom]', prenom);
  params.append('metadata[nom]', nom);
  params.append('metadata[email]', email);

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    return json({ error: 'stripe_error', details: text }, 500);
  }

  const session = await res.json();
  return json({ url: session.url });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

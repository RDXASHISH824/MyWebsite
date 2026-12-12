import { createClient } from '@supabase/supabase-js';

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

export async function onRequestPost({ request, env }) {
  if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) return json({ error: 'JSON required' }, 415);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const name = String(body.customer_name || '').trim();
  const contact = String(body.contact || '').trim();
  const description = String(body.description || '').trim();
  const preferred = ['email', 'whatsapp', 'phone'].includes(body.preferred_contact) ? body.preferred_contact : 'whatsapp';
  if (JSON.stringify(body).length > 24000) return json({ error: 'Request is too large' }, 413);
  if (body.privacy_accepted !== true) return json({ error: 'Privacy acknowledgement required' }, 400);
  if (name.length < 2 || name.length > 120) return json({ error: 'Invalid name' }, 400);
  if (contact.length < 3 || contact.length > 160) return json({ error: 'Invalid contact' }, 400);
  if (description.length < 10 || description.length > 4000) return json({ error: 'Description must be 10-4000 characters' }, 400);

  const url = env.HP_SUPABASE_URL;
  const anon = env.HP_SUPABASE_ANON_KEY;
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return json({ code: 'INQUIRY_CONFIG_MISSING', error: 'Inquiry service is not configured' }, 503);

  let userId = null;
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (token) {
    const auth = createClient(url, anon, clientOptions);
    const { data: { user }, error } = await auth.auth.getUser(token);
    if (error || !user) return json({ error: 'Invalid or expired session' }, 401);
    userId = user.id;
  }
  if (body.user_id && body.user_id !== userId) return json({ error: 'Identity mismatch' }, 403);

  const admin = createClient(url, service, clientOptions);
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  let rate;
  try {
    rate = await admin.rpc('hp_rate_limit', { p_key: `inquiry:${userId || ip}`, p_limit: 5, p_window_seconds: 600 });
  } catch (error) {
    console.error('Inquiry rate-limit request failed', { name: error?.name || 'Error' });
    return json({ code: 'RATE_LIMIT_RPC_UNAVAILABLE', error: 'The enquiry service is temporarily unavailable. Please try again shortly or contact HP INTERIORS directly.' }, 503);
  }
  if (rate.error) {
    console.error('Inquiry rate-limit check failed', { code: rate.error.code || 'database_error' });
    return json({ code: 'RATE_LIMIT_RPC_UNAVAILABLE', error: 'The enquiry service is temporarily unavailable. Please try again shortly or contact HP INTERIORS directly.' }, 503);
  }
  let rateData = rate.data;
  if (typeof rateData === 'string') {
    try {
      rateData = JSON.parse(rateData);
    } catch {
      return json({ error: 'Service temporarily unavailable. Please try again later.' }, 503);
    }
  }
  if (!rateData?.ok) {
    const retry = Math.max(1, Number(rateData?.retryAfterSec) || 600);
    return json({ error: 'Too many requests. Please try again later.', retryAfterSec: retry }, 429, { 'retry-after': String(retry) });
  }

  if (body.saved_design_id) {
    if (!userId) return json({ error: 'Invalid or unauthorized saved design reference' }, 403);
    const { data: design, error } = await admin.from('saved_designs').select('id,user_id').eq('id', body.saved_design_id).maybeSingle();
    if (error || !design || design.user_id !== userId) return json({ error: 'Invalid or unauthorized saved design reference' }, 403);
  }

  const record = {
    user_id: userId,
    customer_name: name,
    contact,
    preferred_contact: preferred,
    product_category: String(body.product_category || '').slice(0, 120) || null,
    description,
    saved_design_id: body.saved_design_id || null,
    source: 'cloudflare-pages-worker',
    status: 'new',
    privacy_accepted: true,
    privacy_accepted_at: new Date().toISOString(),
    client_submission_id: String(body.client_submission_id || '').slice(0, 120) || null,
  };
  let saved;
  try {
    saved = await admin.from('inquiries').insert(record).select('id').single();
  } catch (error) {
    console.error('Inquiry persistence request failed', { name: error?.name || 'Error' });
    return json({ error: 'We could not save your enquiry right now. Please try again or contact HP INTERIORS directly.' }, 500);
  }
  if (saved.error) {
    console.error('Inquiry persistence failed', { code: saved.error.code || 'database_error' });
    if (saved.error.code === '23505') return json({ error: 'This enquiry has already been received. If you need help, contact HP INTERIORS directly.' }, 409);
    return json({ error: 'We could not save your enquiry right now. Please try again or contact HP INTERIORS directly.' }, 500);
  }
  return json({ ok: true, id: saved.data.id }, 200);
}

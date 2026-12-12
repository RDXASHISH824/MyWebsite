import { createClient } from '@supabase/supabase-js';

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const allowedStatus = new Set(['new', 'reviewing', 'in_review', 'contacted', 'quotation_sent', 'quoted', 'completed', 'closed', 'spam']);
function clients(env) {
  const url = env.HP_SUPABASE_URL, anon = env.HP_SUPABASE_ANON_KEY, key = env.SUPABASE_SERVICE_ROLE_KEY;
  return url && anon && key ? { auth: createClient(url, anon, options), service: createClient(url, key, options) } : null;
}
function sessionToken(request) {
  const header = request.headers.get('authorization') || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  const cookie = request.headers.get('cookie') || '';
  const found = cookie.split(';').map(x => x.trim()).find(x => x.startsWith('hp_admin_session='));
  if (!found) return '';
  try { return decodeURIComponent(found.slice('hp_admin_session='.length)); } catch { return ''; }
}
function sameOrigin(request) {
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}
async function requireAdmin(request, env) {
  const db = clients(env);
  if (!db) return { error: json({ error: 'Staging admin service is not configured' }, 501) };
  const token = sessionToken(request);
  if (!token) return { error: json({ error: 'Authentication required' }, 401) };
  const { data: { user }, error } = await db.auth.auth.getUser(token);
  if (error || !user) return { error: json({ error: 'Invalid or expired session' }, 401) };
  const { data: row, error: lookupError } = await db.service.from('admin_users').select('user_id,email').eq('user_id', user.id).maybeSingle();
  if (lookupError || !row) return { error: json({ error: 'Administrator access required' }, 403) };
  return { db: db.service, user, row };
}
async function activity(db, adminId, action, entityType = null, entityId = null, metadata = {}) {
  await db.from('admin_activity_log').insert({ admin_user_id: adminId, action, entity_type: entityType, entity_id: entityId ? String(entityId) : null, metadata });
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const pathAction = url.pathname.split('/').filter(Boolean).at(-1) || 'me';
  const action = url.searchParams.get('action') || (pathAction === 'admin' ? 'me' : pathAction);
  const db = clients(env);
  if (!db) return json({ error: 'Staging admin service is not configured' }, 501);

  if (action === 'login' && request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error: 'Origin rejected' }, 403);
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    const email = String(body.email || '').trim().slice(0, 254);
    const password = String(body.password || '');
    if (!email || !password || password.length > 1024) return json({ error: 'Email and password are required' }, 400);
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const rate = await db.service.rpc('hp_rate_limit', { p_key: `admin_login:${ip}`, p_limit: 8, p_window_seconds: 900 });
    if (rate.error) return json({ error: 'Sign in is temporarily unavailable' }, 503);
    const rateData = typeof rate.data === 'string' ? JSON.parse(rate.data) : rate.data;
    if (!rateData?.ok) return json({ error: 'Too many sign-in attempts. Try again later.' }, 429);
    const { data, error } = await db.auth.auth.signInWithPassword({ email, password });
    if (error || !data.user || !data.session) return json({ error: 'Email or password is incorrect' }, 401);
    const { data: owner } = await db.service.from('admin_users').select('user_id,email').eq('user_id', data.user.id).maybeSingle();
    if (!owner) return json({ error: 'Administrator access required' }, 403);
    const seconds = Math.min(3600, Math.max(60, Number(data.session.expires_in) || 3600));
    const cookie = `hp_admin_session=${encodeURIComponent(data.session.access_token)}; Path=/api/admin; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`;
    return json({ ok: true, admin: { id: owner.user_id, email: owner.email } }, 200, { 'set-cookie': cookie });
  }
  if (action === 'logout' && request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error: 'Origin rejected' }, 403);
    const token = sessionToken(request);
    if (token) {
      try {
        await fetch(`${env.HP_SUPABASE_URL}/auth/v1/logout`, { method: 'POST', headers: { apikey: env.HP_SUPABASE_ANON_KEY, authorization: `Bearer ${token}` } });
      } catch { /* The local secure session is still cleared below. */ }
    }
    return json({ ok: true }, 200, { 'set-cookie': 'hp_admin_session=; Path=/api/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict' });
  }

  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;
  const { db: admin, user, row } = auth;
  let body = {};
  if (request.method === 'POST') {
    if (!sameOrigin(request) && !request.headers.get('authorization')?.startsWith('Bearer ')) return json({ error: 'Origin rejected' }, 403);
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  } else if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  const selectedAction = body.action || url.searchParams.get('action') || action || 'me';
  try {
    if (selectedAction === 'me') return json({ ok: true, admin: { id: row.user_id, email: row.email } });
    if (selectedAction === 'stats') {
      const [total, fresh, contacted, reviewing, quoted, complete, recent, log] = await Promise.all([
        admin.from('inquiries').select('id', { count: 'exact', head: true }),
        admin.from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'new'),
        admin.from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'contacted'),
        admin.from('inquiries').select('id', { count: 'exact', head: true }).in('status', ['reviewing', 'in_review']),
        admin.from('inquiries').select('id', { count: 'exact', head: true }).in('status', ['quotation_sent', 'quoted']),
        admin.from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
        admin.from('inquiries').select('id,customer_name,product_category,status,created_at').order('created_at', { ascending: false }).limit(8),
        admin.from('admin_activity_log').select('id,action,entity_type,entity_id,created_at,metadata').order('created_at', { ascending: false }).limit(10),
      ]);
      for (const result of [total, fresh, contacted, reviewing, quoted, complete, recent, log]) if (result.error) throw result.error;
      return json({ ok: true, stats: { inquiries: total.count || 0, new: fresh.count || 0, contacted: contacted.count || 0, discussion: reviewing.count || 0, quotation_sent: quoted.count || 0, completed: complete.count || 0 }, recent: recent.data || [], activity: log.data || [], schemaLimitedStatuses: ['project_confirmed', 'rejected'] });
    }
    if (selectedAction === 'inquiries' || selectedAction === 'quotes') {
      const q = (url.searchParams.get('q') || '').trim().replace(/[%,()]/g, '');
      const status = url.searchParams.get('status') || '';
      const category = (url.searchParams.get('category') || '').trim().replace(/[%]/g, '');
      let query = admin.from('inquiries').select('id,user_id,customer_name,contact,preferred_contact,product_category,description,saved_design_id,source,status,created_at').order('created_at', { ascending: false }).limit(300);
      if (status && allowedStatus.has(status)) query = query.eq('status', status);
      if (category) query = query.ilike('product_category', `%${category}%`);
      if (q) query = query.or(`customer_name.ilike.%${q}%,contact.ilike.%${q}%,description.ilike.%${q}%`);
      const { data, error } = await query;
      if (error) throw error;
      return json({ ok: true, inquiries: data || [] });
    }
    if (selectedAction === 'inquiry') {
      const id = url.searchParams.get('id');
      if (!id) return json({ error: 'id required' }, 400);
      const [inq, notes] = await Promise.all([
        admin.from('inquiries').select('*').eq('id', id).maybeSingle(),
        admin.from('inquiry_notes').select('id,note,admin_user_id,created_at').eq('inquiry_id', id).order('created_at', { ascending: false }).limit(100),
      ]);
      if (inq.error || notes.error) throw inq.error || notes.error;
      let saved = null;
      if (inq.data?.saved_design_id) { const result = await admin.from('saved_designs').select('*').eq('id', inq.data.saved_design_id).maybeSingle(); saved = result.data; }
      return json({ ok: true, inquiry: inq.data, notes: notes.data || [], saved_design: saved });
    }
    if (selectedAction === 'update_inquiry' && request.method === 'POST') {
      const id = String(body.id || ''), status = String(body.status || '');
      if (!id || !allowedStatus.has(status)) return json({ error: 'Invalid request' }, 400);
      const { data, error } = await admin.from('inquiries').update({ status }).eq('id', id).select('id,status').single();
      if (error) throw error;
      await activity(admin, user.id, 'update_inquiry_status', 'inquiry', id, { status });
      return json({ ok: true, inquiry: data });
    }
    if (selectedAction === 'add_note' && request.method === 'POST') {
      const inquiryId = String(body.inquiry_id || ''), note = String(body.note || '').trim();
      if (!inquiryId || !note || note.length > 4000) return json({ error: 'Invalid note' }, 400);
      const { data, error } = await admin.from('inquiry_notes').insert({ inquiry_id: inquiryId, admin_user_id: user.id, note }).select('id,created_at').single();
      if (error) throw error;
      await activity(admin, user.id, 'add_internal_note', 'inquiry', inquiryId, { note_id: data.id });
      return json({ ok: true, note: data });
    }
    if (selectedAction === 'activity') {
      const { data, error } = await admin.from('admin_activity_log').select('id,admin_user_id,action,entity_type,entity_id,metadata,created_at').order('created_at', { ascending: false }).limit(200);
      if (error) throw error;
      return json({ ok: true, activity: data || [] });
    }
    return json({ error: 'Unknown action' }, 400);
  } catch (error) {
    console.error('Admin API request failed', { code: error.code || 'database_error' });
    return json({ error: 'Request failed' }, 500);
  }
}

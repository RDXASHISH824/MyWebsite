import { createClient } from '@supabase/supabase-js';
// Netlify Function: secure server-side validation path for quote/inquiry submissions.
// Set HP_SUPABASE_URL, HP_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY in Netlify env.
// Identity is derived from a verified Supabase session token; client-supplied user_id is never trusted.
// Abuse protection: ATOMIC durable rate limit via public.hp_rate_limit() RPC (service role), FAIL-CLOSED.
// Saved-design ownership: enforced in app code AND at DB level (trigger from migration 000006).
// NOTE: default returns 501 if server env is missing.

const RATE_LIMIT = 5;                    // max submissions
const RATE_WINDOW_MS = 10 * 60 * 1000;   // per 10 minutes
const RATE_WINDOW_SEC = Math.floor(RATE_WINDOW_MS / 1000);

export default async (req) => {
  if (req.method !== 'POST') return new Response(JSON.stringify({error:'Method not allowed'}),{status:405,headers:{'content-type':'application/json'}});
  const env = (k)=> (typeof Netlify !== 'undefined' && Netlify.env ? Netlify.env.get(k) : (globalThis.process?.env?.[k]));
  const url = env('HP_SUPABASE_URL'); const service = env('SUPABASE_SERVICE_ROLE_KEY'); const anon = env('HP_SUPABASE_ANON_KEY');
  let body; try { body = await req.json(); } catch { return json({error:'Invalid JSON'},400); }
  const name=String(body.customer_name||'').trim(), contact=String(body.contact||'').trim(), desc=String(body.description||'').trim();
  const pref=['email','whatsapp','phone'].includes(body.preferred_contact)?body.preferred_contact:'whatsapp';
  if(!body.privacy_accepted) return json({error:'Privacy acknowledgement required'},400);
  if(name.length<2||name.length>120) return json({error:'Invalid name'},400);
  if(contact.length<3||contact.length>160) return json({error:'Invalid contact'},400);
  if(desc.length<10||desc.length>4000) return json({error:'Description must be 10-4000 characters'},400);
  if(!url||!service) return json({error:'Server not configured','hint':'Set HP_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to enable secure inquiry submission. Direct client-side inserts are not a supported fallback.'},501);

  // SECURITY: do not trust body.user_id. Derive the authenticated identity from the
  // bearer token via getUser(). A verified user id is used; otherwise the inquiry is a guest.
  let verifiedUserId = null;
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (token && anon) {
    const authClient = createClient(url, anon, {auth:{persistSession:false}});
    const { data:{ user }, error } = await authClient.auth.getUser(token);
    if (error || !user) return json({error:'Invalid or expired session'},401);
    verifiedUserId = user.id;
  }
  // A client-supplied user_id that disagrees with the verified identity is a spoofing attempt.
  if (body.user_id && verifiedUserId && body.user_id !== verifiedUserId) {
    return json({error:'Identity mismatch'},403);
  }

  // ABUSE PROTECTION: atomic durable rate limit via Postgres RPC. FAIL-CLOSED:
  // if the limiter cannot be enforced, reject with 503 rather than silently allowing
  // unrestricted submissions (rate limiting is a required security control).
  const ip = (req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  const rlKey = 'inquiry:' + (verifiedUserId || ip);
  const rl = await consumeRateLimit(url, service, rlKey, RATE_LIMIT, RATE_WINDOW_SEC);
  if (!rl.ok) {
    if (rl.error) {
      // Limiter infrastructure unavailable -> fail closed.
      console.error('rate-limit enforcement unavailable', rl.error);
      return json({error:'Service temporarily unavailable. Please try again later.'},503);
    }
    // Over the limit -> 429 with Retry-After.
    return json({error:'Too many requests. Please try again later.','retryAfterSec':rl.retryAfterSec}, 429, {'retry-after': String(rl.retryAfterSec)});
  }

  // ----- Saved-design ownership validation (app-layer; DB trigger is defense-in-depth) -----
  // Uniform error for "not found" vs "not owned" to avoid leaking existence of others' designs.
  if (body.saved_design_id) {
    const checkClient = createClient(url, service, {auth:{persistSession:false}});
    const { data: design, error: dErr } = await checkClient
      .from('saved_designs')
      .select('id,user_id')
      .eq('id', body.saved_design_id)
      .maybeSingle();
    // Guests cannot reference saved designs; authenticated users must own the design.
    const authorized = !dErr && design && verifiedUserId && design.user_id === verifiedUserId;
    if (!authorized) {
      // Do not reveal whether the design exists or belongs to someone else.
      return json({error:'Invalid or unauthorized saved design reference'},403);
    }
  }
  // -----------------------------------------------------------------------------------------

  const sb = createClient(url, service, {auth:{persistSession:false}});
  const payload={user_id:verifiedUserId,customer_name:name,contact,preferred_contact:pref,product_category:body.product_category||null,description:desc,saved_design_id:body.saved_design_id||null,source:body.source||'netlify-function',status:'new',privacy_accepted:true,privacy_accepted_at:new Date().toISOString(),client_submission_id:body.client_submission_id||null};
  const {data,error} = await sb.from('inquiries').insert(payload).select('id').single();
  if(error) return json({error:'Submission failed'},500);
  return json({ok:true,id:data.id},200);
};

// Atomic fixed-window rate limiter via Postgres RPC public.hp_rate_limit().
// Returns { ok, retryAfterSec, error }. Sets error when enforcement is unavailable (fail-closed caller).
async function consumeRateLimit(url, service, key, limit, windowSec) {
  try {
    const sb = createClient(url, service, { auth: { persistSession: false } });
    const { data, error } = await sb.rpc('hp_rate_limit', {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSec,
    });
    if (error) return { ok: false, retryAfterSec: 0, error: error.message || 'rpc_failed' };
    // data is jsonb: { ok, count, retryAfterSec }
    const obj = typeof data === 'string' ? JSON.parse(data) : data;
    return { ok: !!obj.ok, retryAfterSec: Number(obj.retryAfterSec) || 0, error: null };
  } catch (e) {
    return { ok: false, retryAfterSec: 0, error: (e && e.message) || 'exception' };
  }
}

function json(obj,status=200,extraHeaders){ return new Response(JSON.stringify(obj),{status,headers:Object.assign({'content-type':'application/json','cache-control':'no-store'},extraHeaders||{})}); }
export const config = { path: '/.netlify/functions/submit-inquiry' };
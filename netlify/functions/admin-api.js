import { createClient } from '@supabase/supabase-js';

function json(obj, status=200) { return new Response(JSON.stringify(obj), { status, headers: {'content-type':'application/json','cache-control':'no-store'} }); }
function env(k){ try { return Netlify?.env?.get(k); } catch { return globalThis.process?.env?.[k]; } }
function getBearer(req){ const h=req.headers.get('authorization')||''; return h.startsWith('Bearer ')?h.slice(7):''; }

async function requireAdmin(req){
  const token=getBearer(req); if(!token) return { error: json({error:'Authentication required'},401) };
  const url=env('HP_SUPABASE_URL')||env('SUPABASE_URL'); const anon=env('HP_SUPABASE_ANON_KEY')||env('SUPABASE_ANON_KEY'); const service=env('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!anon||!service) return { error: json({error:'Server not configured'},501) };
  const authClient=createClient(url, anon, {auth:{persistSession:false}});
  const {data:{user}, error}=await authClient.auth.getUser(token);
  if(error||!user) return { error: json({error:'Invalid session'},401) };
  const admin=createClient(url, service, {auth:{persistSession:false}});
  const {data:row}=await admin.from('admin_users').select('user_id,email').eq('user_id',user.id).maybeSingle();
  if(!row) return { error: json({error:'Administrator access required'},403) };
  return { user, adminRow:row, admin };
}

async function log(admin, adminId, action, entityType, entityId, metadata={}){
  await admin.from('admin_activity_log').insert({admin_user_id:adminId, action, entity_type:entityType||null, entity_id:entityId?String(entityId):null, metadata});
}

const ALLOWED_STATUS=new Set(['new','reviewing','contacted','quotation_sent','completed','closed','spam','in_review','quoted']);

export default async (req) => {
  const { user, adminRow, admin, error } = await requireAdmin(req); if(error) return error;
  let body={}; if(req.method==='POST'){ try{ body=await req.json(); }catch{ return json({error:'Invalid JSON'},400);} }
  const url=new URL(req.url); const action = body.action || url.searchParams.get('action') || 'me';
  try {
    if(action==='me') return json({ok:true, admin:{id:adminRow.user_id,email:adminRow.email}});

    if(action==='stats'){
      const [p,i,n,r,qs,c,recent,activity] = await Promise.all([
        admin.from('profiles').select('id',{count:'exact',head:true}),
        admin.from('inquiries').select('id',{count:'exact',head:true}),
        admin.from('inquiries').select('id',{count:'exact',head:true}).eq('status','new'),
        admin.from('inquiries').select('id',{count:'exact',head:true}).in('status',['reviewing','in_review']),
        admin.from('inquiries').select('id',{count:'exact',head:true}).in('status',['quotation_sent','quoted']),
        admin.from('inquiries').select('id',{count:'exact',head:true}).eq('status','completed'),
        admin.from('inquiries').select('id,customer_name,product_category,status,created_at').order('created_at',{ascending:false}).limit(8),
        admin.from('admin_activity_log').select('id,action,entity_type,entity_id,created_at,metadata').order('created_at',{ascending:false}).limit(10),
      ]);
      return json({ok:true,stats:{customers:p.count||0,inquiries:i.count||0,new:n.count||0,reviewing:r.count||0,quotation_sent:qs.count||0,completed:c.count||0},recent:recent.data||[],activity:activity.data||[]});
    }

    if(action==='customers'){
      const q=(url.searchParams.get('q')||'').trim();
      let reqq=admin.from('profiles').select('id,full_name,phone,preferred_contact,created_at,updated_at').order('created_at',{ascending:false}).limit(200);
      if(q) reqq=reqq.or(`full_name.ilike.%${q.replace(/[%(),]/g,'')}%,phone.ilike.%${q.replace(/[%(),]/g,'')}%`);
      const {data,error}=await reqq; if(error) throw error;
      return json({ok:true,customers:data||[]});
    }

    if(action==='customer'){
      const id=url.searchParams.get('id'); if(!id) return json({error:'id required'},400);
      const [prof,inq,designs]=await Promise.all([
        admin.from('profiles').select('*').eq('id',id).maybeSingle(),
        admin.from('inquiries').select('id,product_category,status,created_at,description,contact,preferred_contact').eq('user_id',id).order('created_at',{ascending:false}).limit(100),
        admin.from('saved_designs').select('id,design_name,furniture_model_id,product_name,updated_at').eq('user_id',id).order('updated_at',{ascending:false}).limit(100),
      ]);
      await log(admin,user.id,'view_customer','customer',id,{});
      return json({ok:true,customer:prof.data||{id},inquiries:inq.data||[],saved_designs:designs.data||[]});
    }

    if(action==='inquiries' || action==='quotes'){
      const q=(url.searchParams.get('q')||'').trim();
      const status=url.searchParams.get('status')||'';
      const cat=(url.searchParams.get('category')||'').trim();
      let r=admin.from('inquiries').select('id,user_id,customer_name,contact,preferred_contact,product_category,description,saved_design_id,source,status,created_at').order('created_at',{ascending:false}).limit(300);
      if(status && ALLOWED_STATUS.has(status)) r=r.eq('status',status);
      if(cat) r=r.ilike('product_category',`%${cat.replace(/[%]/g,'')}%`);
      if(q) r=r.or(`customer_name.ilike.%${q.replace(/[%(),]/g,'')}%,contact.ilike.%${q.replace(/[%(),]/g,'')}%,description.ilike.%${q.replace(/[%(),]/g,'')}%`);
      const {data,error}=await r; if(error) throw error;
      return json({ok:true,inquiries:data||[]});
    }

    if(action==='inquiry'){
      const id=url.searchParams.get('id'); if(!id) return json({error:'id required'},400);
      const [inq,notes,design]=await Promise.all([
        admin.from('inquiries').select('*').eq('id',id).maybeSingle(),
        admin.from('inquiry_notes').select('id,note,admin_user_id,created_at').eq('inquiry_id',id).order('created_at',{ascending:false}).limit(100),
        null
      ]);
      let saved=null; if(inq.data?.saved_design_id) { const s=await admin.from('saved_designs').select('*').eq('id',inq.data.saved_design_id).maybeSingle(); saved=s.data; }
      return json({ok:true,inquiry:inq.data,notes:notes.data||[],saved_design:saved});
    }

    if(action==='update_inquiry' && req.method==='POST'){
      const id=String(body.id||''); const status=String(body.status||'');
      if(!id||!ALLOWED_STATUS.has(status)) return json({error:'Invalid request'},400);
      const {data,error}=await admin.from('inquiries').update({status}).eq('id',id).select('id,status').single();
      if(error) throw error;
      await log(admin,user.id,'update_inquiry_status','inquiry',id,{status});
      return json({ok:true,inquiry:data});
    }

    if(action==='add_note' && req.method==='POST'){
      const inquiry_id=String(body.inquiry_id||''); const note=String(body.note||'').trim();
      if(!inquiry_id||note.length<1||note.length>4000) return json({error:'Invalid note'},400);
      const {data,error}=await admin.from('inquiry_notes').insert({inquiry_id,admin_user_id:user.id,note}).select('id,created_at').single();
      if(error) throw error;
      await log(admin,user.id,'add_internal_note','inquiry',inquiry_id,{note_id:data.id});
      return json({ok:true,note:data});
    }

    if(action==='activity'){
      const {data,error}=await admin.from('admin_activity_log').select('id,admin_user_id,action,entity_type,entity_id,metadata,created_at').order('created_at',{ascending:false}).limit(200);
      if(error) throw error;
      return json({ok:true,activity:data||[]});
    }

    return json({error:'Unknown action'},400);
  } catch(e){
    console.error(e);
    return json({error:'Request failed'},500);
  }
};
export const config = {};

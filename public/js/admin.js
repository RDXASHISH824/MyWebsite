/* HP INTERIORS admin client helpers. Uses authenticated Supabase session token and verifies admin via Netlify Function (server-side admin_users check). */
(function(){
  const A=()=>window.HP_ACCOUNT; const S=()=>window.HP_SUPABASE;
  async function token(){ const c=S()&&S().getClient&&S().getClient(); if(!c) return null; const {data}=await c.auth.getSession(); return data?.session?.access_token||null; }
  async function api(action, opts={}){
    const t=await token(); if(!t) throw new Error('Authentication required');
    const method=opts.method||'GET';
    const url='/api/admin?action='+encodeURIComponent(action)+(method==='GET'&&opts.query?'&'+new URLSearchParams(opts.query).toString():'');
    const res=await fetch(url,{method,headers:{'authorization':'Bearer '+t,'content-type':'application/json'},body:method==='POST'?JSON.stringify(opts.body||{}):undefined});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||data.error) throw new Error(data.error||('Request failed ('+res.status+')'));
    return data;
  }
  function fmtDate(s){ try{return new Date(s).toLocaleString();}catch{return s||'';} }
  function waContact(contact,text){ const n=String(contact||'').replace(/\D/g,''); const num=n.length===10?('91'+n):n||A()?.WA||'919657826473'; return `https://wa.me/${num}?text=${encodeURIComponent(text||'Hello from HP INTERIORS')}`; }
  async function requireAdminPage(msgEl){
    const acct=A(); if(!acct||!acct.configured()){ if(msgEl) acct.msg(msgEl,'warn','Supabase/Netlify configuration required.'); return null; }
    const s=await acct.getSession(); if(!s){ location.href='admin-login.html?next='+encodeURIComponent(location.href); return null; }
    try { const me=await api('me'); return me.admin; }
    catch(e){ if(msgEl) acct.msg(msgEl,'error',e.message.includes('Administrator')?'Access denied: this account is not an administrator.':'Unable to verify administrator access: '+e.message); await S().getClient().auth.signOut(); setTimeout(()=>location.href='admin-login.html',900); return null; }
  }
  window.HP_ADMIN={api,requireAdminPage,fmtDate,waContact,token};
})();

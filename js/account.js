/* HP INTERIORS account/auth/data layer (Supabase). Graceful when unconfigured. */
(function(){
  const WA='919657826473';
  const S=()=>window.HP_SUPABASE;
  const client=()=>S()&&S().getClient?S().getClient():null;
  const configured=()=>!!client();
  const esc=(s)=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const waLink=(text)=>`https://wa.me/${WA}?text=${encodeURIComponent(text||'')}`;
  function msg(el,type,text){ if(!el) return; el.className='acct-msg '+(type||'info'); el.textContent=text||''; el.hidden=!text; }
  function requireConfig(el){ if(!configured()){ msg(el,'warn','Customer accounts require Supabase configuration. See SUPABASE_SETUP.md. No data has been saved.'); return false;} return true; }

  async function getSession(){ const c=client(); if(!c) return null; const {data}=await c.auth.getSession(); return data&&data.session; }
  async function getUser(){ const s=await getSession(); return s&&s.user; }

  async function signUp(email,password,fullName,el){
    if(!requireConfig(el)) return;
    const c=client();
    const {data,error}=await c.auth.signUp({email,password,options:{data:{full_name:fullName||''}, emailRedirectTo: location.origin+location.pathname}});
    if(error){ msg(el,'error',error.message); return; }
    msg(el,'ok','Account created. Check your email to verify your address before signing in.');
  }
  async function signIn(email,password,el){
    if(!requireConfig(el)) return;
    const c=client(); const {error}=await c.auth.signInWithPassword({email,password});
    if(error){ msg(el,'error',error.message); return; }
    msg(el,'ok','Signed in. Redirecting…'); setTimeout(()=>location.href='profile.html',600);
  }
  async function signOut(){ const c=client(); if(c) await c.auth.signOut(); location.href='account.html'; }
  async function resetPassword(email,el){
    if(!requireConfig(el)) return;
    const c=client(); const {error}=await c.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/account.html?mode=reset'});
    if(error){ msg(el,'error',error.message); return; }
    msg(el,'ok','If an account exists, a password reset email has been sent.');
  }
  async function updatePassword(password,el){
    if(!requireConfig(el)) return;
    const c=client(); const {error}=await c.auth.updateUser({password});
    if(error){ msg(el,'error',error.message); return; }
    msg(el,'ok','Password updated. You can continue using your account.');
  }

  async function getProfile(){ const u=await getUser(); if(!u) return null; const c=client(); const {data,error}=await c.from('profiles').select('*').eq('id',u.id).maybeSingle(); if(error) throw error; return data||{id:u.id,full_name:u.user_metadata&&u.user_metadata.full_name}; }
  async function upsertProfile(patch,el){ if(!requireConfig(el)) return false; const u=await getUser(); if(!u){ msg(el,'error','Please sign in.'); return false; } const c=client(); const {error}=await c.from('profiles').upsert({id:u.id,...patch},{onConflict:'id'}).select().single(); if(error){ msg(el,'error','Could not save profile: '+error.message); return false;} msg(el,'ok','Profile updated.'); return true; }

  async function listFavourites(){ const u=await getUser(); if(!u) return []; const {data,error}=await client().from('favourites').select('*').eq('user_id',u.id).order('created_at',{ascending:false}); if(error) throw error; return data||[]; }
  async function isFavourite(productId){ const u=await getUser(); if(!u) return false; const {data}=await client().from('favourites').select('id').eq('user_id',u.id).eq('product_id',productId).maybeSingle(); return !!data; }
  async function toggleFavourite(product,el){ if(!requireConfig(el)) return {ok:false}; const u=await getUser(); if(!u){ location.href='account.html?next='+encodeURIComponent(location.href); return {ok:false,auth:true}; } const c=client(); const ex=await c.from('favourites').select('id').eq('user_id',u.id).eq('product_id',product.id).maybeSingle(); if(ex.data){ const {error}=await c.from('favourites').delete().eq('id',ex.data.id); if(error){msg(el,'error',error.message);return {ok:false};} return {ok:true,added:false}; }
    const {error}=await c.from('favourites').insert({user_id:u.id,product_id:product.id,product_name:product.name,product_image:product.image||'',category:product.category||''}); if(error){msg(el,'error','Could not save favourite: '+error.message);return {ok:false};} return {ok:true,added:true}; }

  async function listSavedDesigns(){ const u=await getUser(); if(!u) return []; const {data,error}=await client().from('saved_designs').select('*').eq('user_id',u.id).order('updated_at',{ascending:false}); if(error) throw error; return data||[]; }
  async function saveDesign(design,el){ if(!requireConfig(el)) return null; const u=await getUser(); if(!u){ location.href='account.html?next='+encodeURIComponent(location.href); return null; } const c=client(); const payload={user_id:u.id,design_name:design.design_name||'Saved Design',furniture_model_id:design.furniture_model_id,product_name:design.product_name||'',selected_colours:design.selected_colours||{},selected_material_finishes:design.selected_material_finishes||{},configuration_details:design.configuration_details||{}};
    const q = design.id ? c.from('saved_designs').update(payload).eq('id',design.id).eq('user_id',u.id).select().single() : c.from('saved_designs').insert(payload).select().single();
    const {data,error}=await q; if(error){ msg(el,'error','Could not save design: '+error.message); return null; } msg(el,'ok','Design saved.'); return data; }
  async function deleteSavedDesign(id,el){ if(!requireConfig(el)) return false; const u=await getUser(); if(!u) return false; const {error}=await client().from('saved_designs').delete().eq('id',id).eq('user_id',u.id); if(error){msg(el,'error',error.message);return false;} return true; }
  async function renameSavedDesign(id,name,el){ return saveDesign({id,design_name:name},el); }

  async function submitInquiry(inq,el){
    if(!requireConfig(el)) return null;
    if(!inq.privacy_accepted){ msg(el,'error','Please accept the privacy notice before submitting.'); return null; }
    const s=await getSession(); const token=s?.access_token||null;
    const headers={'content-type':'application/json'};
    if(token) headers['authorization']='Bearer '+token;
    const payload={user_id:s?.user?.id||null,customer_name:inq.customer_name,contact:inq.contact,preferred_contact:inq.preferred_contact,product_category:inq.product_category||null,description:inq.description,saved_design_id:inq.saved_design_id||null,source:inq.source||'quote-form',privacy_accepted:true,client_submission_id:inq.client_submission_id||null};
    try {
      const res=await fetch('/.netlify/functions/submit-inquiry',{method:'POST',headers,body:JSON.stringify(payload)});
      const data=await res.json().catch(()=>({}));
      if(!res.ok){
        if(res.status===429){
          const waitMsg=data.retryAfterSec?(' (Please wait '+Math.ceil(data.retryAfterSec/60)+' min before trying again)'):'';
          msg(el,'error',(data.error||'Too many quote requests.')+waitMsg);
        } else if(res.status===503){
          msg(el,'error','Inquiry service temporarily unavailable. Please try again later or reach out via WhatsApp.');
        } else {
          msg(el,'error',data.error||('Submission failed ('+res.status+')'));
        }
        return null;
      }
      msg(el,'ok','Quote request submitted successfully. Reference: '+data.id);
      return data;
    } catch(err){
      msg(el,'error','Network error submitting request. Please try again or contact via WhatsApp.');
      return null;
    }
  }
  async function listMyInquiries(){ const u=await getUser(); if(!u) return []; const {data,error}=await client().from('inquiries').select('id,product_category,description,status,created_at').eq('user_id',u.id).order('created_at',{ascending:false}); if(error) throw error; return data||[]; }

  function updateNavAuth(session){
    document.querySelectorAll('[data-auth="in"]').forEach(e=>e.hidden=!session);
    document.querySelectorAll('[data-auth="out"]').forEach(e=>e.hidden=!!session);
    const label=document.querySelector('[data-auth-label]'); if(label) label.textContent=session?'My Account':'Sign In';
  }
  async function initNavAuth(){ if(!configured()) { updateNavAuth(null); return; } const c=client(); const {data:{subscription}}=c.auth.onAuthStateChange((_e,s)=>updateNavAuth(s)); const {data}=await c.auth.getSession(); updateNavAuth(data.session); window.addEventListener('beforeunload',()=>subscription&&subscription.unsubscribe()); }
  function requireAuthPage(){ if(!configured()) return; getSession().then(s=>{ if(!s) location.href='account.html?next='+encodeURIComponent(location.href); }); }

  window.HP_ACCOUNT={WA,esc,waLink,msg,requireConfig,configured,getSession,getUser,signUp,signIn,signOut,resetPassword,updatePassword,getProfile,upsertProfile,listFavourites,isFavourite,toggleFavourite,listSavedDesigns,saveDesign,deleteSavedDesign,renameSavedDesign,submitInquiry,listMyInquiries,initNavAuth,updateNavAuth,requireAuthPage};
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',initNavAuth); else initNavAuth();
})();

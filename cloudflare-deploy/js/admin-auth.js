/* Admin-only shared helpers. Customer account features were removed. */
(function(){
 const S=()=>window.HP_SUPABASE;
 const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function msg(el,type,text){if(!el)return;el.className='acct-msg '+(type||'info');el.textContent=text||'';el.hidden=!text;}
 const configured=()=>!!(S()&&S().getClient&&S().getClient());
 async function getSession(){const c=S()&&S().getClient&&S().getClient();if(!c)return null;const {data}=await c.auth.getSession();return data&&data.session;}
 const WA='919657826473',waLink=text=>`https://wa.me/${WA}?text=${encodeURIComponent(text||'')}`;
 window.HP_ACCOUNT={esc,msg,configured,getSession,WA,waLink};
})();

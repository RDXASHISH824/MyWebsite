/* HP INTERIORS — Supabase client (public/anon key only). 
   Configure via js/supabase-config.js (generated from env on Netlify) or meta tags.
   DO NOT put service_role keys in browser code. */
(function () {
  const cfg = window.HP_SUPABASE_CONFIG || {};
  const url = cfg.url || document.querySelector('meta[name="supabase-url"]')?.content || '';
  const anon = cfg.anonKey || document.querySelector('meta[name="supabase-anon-key"]')?.content || '';
  function hasConfig() { return /^https:\/\//.test(url) && anon && !anon.includes('REPLACE'); }
  window.HP_SUPABASE = {
    url, anonKey: anon, hasConfig,
    client: null,
    getClient() {
      if (this.client) return this.client;
      if (!hasConfig()) return null;
      if (!window.supabase || !window.supabase.createClient) { console.warn('Supabase JS not loaded'); return null; }
      this.client = window.supabase.createClient(url, anon, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
      return this.client;
    }
  };
})();

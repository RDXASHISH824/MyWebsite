# Cloudflare Pages environment variables

Configure these in the existing `hpinteriors` Pages project:

- `HP_SUPABASE_URL` — approved project URL.
- `HP_SUPABASE_ANON_KEY` — matching public anon key.
- `SUPABASE_SERVICE_ROLE_KEY` — server-only secret; never place in public files.

The repository contains conflicting Supabase project references. Confirm the intended environment before filling `js/supabase-config.js` or setting Cloudflare variables.

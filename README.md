# Runatomy

Greek-first running coaching application for Zisis Petsopoulos Coaching.

## Production setup

1. Create a Supabase project in the EU region.
2. Run `supabase/migrations/20261220000000_runatomy.sql`.
3. Create the coach account with email `zisispetsopoulos@gmail.com` and the coach password.
4. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in GitHub Actions or your hosting environment.

The anon key is public. Never add the Supabase service-role key to frontend code or environment variables exposed to the browser.

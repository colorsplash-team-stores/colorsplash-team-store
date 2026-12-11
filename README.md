# ColorSplash Team Store

Online team stores for ColorSplash Uniforms & Embroidery (Pueblo, CO).

- `index.html` — the whole site: team store pages (`/s/<team>`) and the store admin (`/admin`).
- `vercel.json` — routes for Vercel.
- `supabase-setup.sql` — database setup for the Supabase project `colorsplash-team-store`.
- `teams/` and `brand/` — logos.
- `api/sanmar-lookup.js` and `lib/sanmar.js` — the admin's "Get from SanMar" button. It looks up a SanMar style
  (colors, sizes, your cost, photos) through SanMar's web services and keeps the results in the `sanmar_catalog` table.
  It needs `SANMAR_CUSTOMER_NUMBER`, `SANMAR_USERNAME` and `SANMAR_PASSWORD` (a SanMar.com web user) in Vercel's
  environment variables.

Each push to `main` deploys to Vercel.

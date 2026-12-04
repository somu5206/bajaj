# MediConnect – Smart Healthcare & Tourism

MediConnect is a React/Vite static site. Supabase provides shared appointment storage and the API; Daily provides private video rooms. Doctor fees and hospital affiliations are demo data. Confirm real fees and availability with providers before booking.

Without Supabase frontend settings, the site falls back to local demo mode instead of failing: bookings and admin status changes are stored only in that browser, and video opens a camera preview without connecting a doctor. The local demo admin is `admin` / `care2026-demo`; this is public demo access, not secure authentication. Do not use real patient information in this mode.

## Configure Supabase

1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/migrations/20261204110000_create_appointments.sql`](./supabase/migrations/20261204110000_create_appointments.sql).
3. Install the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started), then link the project and deploy the API:

   ```sh
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase functions deploy mediconnect-api
   ```

   The function is configured with JWT verification disabled because it uses its own admin sessions and patient access tokens. Keep the Supabase service-role key inside Supabase; it is supplied to the Edge Function and must never be added to the static site's environment.

4. In **Supabase → Edge Functions → Secrets**, set:
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD` (use a strong, unique password)
   - `SESSION_SECRET` (random value, at least 32 characters)
   - `DAILY_API_KEY` (required for live video rooms)
   - `APP_ORIGINS` (comma-separated exact site origins, such as `https://bajaj-566z.onrender.com`)

   Add local origins such as `http://localhost:5173` to `APP_ORIGINS` if needed during development. Do not include trailing slashes.

## Run the static site locally

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and either `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY` from the Supabase project's API settings. The anon/publishable key is public; never use the service-role key here.
3. Run:

   ```sh
   npm install
   npm run dev
   ```

The site talks to the configured Supabase project. Bookings are shared with the admin inbox. Video bookings are saved immediately; an admin creates their private Daily room from the inbox after `DAILY_API_KEY` is configured.

## Deploy the existing Render Static Site

Keep the service type as **Static Site**:

- **Build command:** `npm install && npm run build`
- **Publish directory:** `dist`
- Add `VITE_SUPABASE_URL` and either `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY` to the Render environment, then trigger a new deploy.
- Set the exact Render site origin in Supabase's `APP_ORIGINS` secret. Secret changes take effect immediately.

The static site does not need a start command or a separate Render Web Service.

## Data and privacy

Patients can access bookings on the device used to make them. Admins can track all bookings across devices and manage status. Daily video rooms are private and are provisioned by an authenticated admin. This is a demo, not a production-ready medical records system; do not enter real patient information until privacy, security, access, and retention requirements have been reviewed.

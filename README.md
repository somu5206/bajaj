# MediConnect – India Doctor Directory

MediConnect is a React/Vite static site with an India-focused doctor and hospital directory. Doctor names, qualifications, and hospital affiliations are sourced from public Medanta and Narayana Health directories; each doctor card links to its source. Hospital cards open internal MediConnect detail pages and do not navigate to provider websites. MediConnect is not affiliated with or endorsed by those providers.

Hospital photos are bundled locally and attributed on their detail pages:
- [AIIMS New Delhi](https://commons.wikimedia.org/wiki/File:All_India_Institute_of_Medical_Science_New_Delhi_during_COVID-19_pandemic_in_Delhi_IMG_20210316_092102.jpg) by Sumita Roy Dutta (CC BY-SA 4.0).
- [Medanta](https://commons.wikimedia.org/wiki/File:The_Prime_Minister,_Dr._Manmohan_Singh_and_the_Chairperson,_National_Advisory_Council,_Smt._Sonia_Gandhi_inquires_about_the_health_of_Shri_V.C._Shukla,_at_Medanta_Hospital,_in_Gurgaon,_Haryana_on_May_26,_2013.jpg) by the Prime Minister's Office, Government of India (GODL-India, 2013; cropped).
- [Narayana Health City](https://commons.wikimedia.org/wiki/File:Mazumdar_Shaw_Medical_Center,_Narayana_Health_City,_Bangalore.jpg) by Paliwiki (CC BY-SA 4.0).
- [Apollo Proton Cancer Centre](https://commons.wikimedia.org/wiki/File:Apollo_Proton_Cancer_Centre,_Chennai.jpg) by HemanthOS (CC BY-SA 4.0).
- [Tata Memorial Hospital](https://commons.wikimedia.org/wiki/File:Homi_Bhabha_Block_at_Tata_Memorial_Hospital_Mumbai.jpg) by Reetesh Chaurasia (CC BY-SA 4.0).
- [Christian Medical College, Vellore](https://commons.wikimedia.org/wiki/File:CMCH_Vellore.JPG) by Lubap (CC BY 3.0).

Landmark photo credits are plain text and do not link away from the site.

Consultation fees and schedules are not published because they have not been verified. Contact the hospital directly to confirm qualifications, current fees, availability, and appointment details. The booking form saves a MediConnect request; it does not reserve a hospital slot or confirm an appointment with a listed doctor.

Without Supabase frontend settings, the site falls back to local demo mode instead of failing: requests and admin status changes are stored only in that browser, and video opens a camera preview without connecting a doctor. With cloud settings, requests are stored in Supabase; they are still not sent to hospital scheduling systems. An admin can create a Daily room, but the listed doctor is not automatically connected. The local demo admin is `admin` / `care2026-demo`; this is public demo access, not secure authentication. Do not use real patient information in this mode.

## Configure Supabase

1. Create a Supabase project.
2. In the Supabase SQL Editor, run the files in [`supabase/migrations/`](./supabase/migrations/) in filename order. This creates the appointments table and allows unknown consultation fees and pending requests.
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

Patients can access requests on the device used to make them. Admins can track shared requests across devices and manage status. Daily video rooms are private and are provisioned by an authenticated admin; creating a room does not arrange a consultation with a listed doctor. Hospital and doctor profiles are informational and may change; verify details directly with the provider. This is a demo, not a production-ready medical records system; do not enter real patient information until privacy, security, access, and retention requirements have been reviewed.

# MediConnect – Smart Healthcare & Tourism

MediConnect is a React/Vite healthcare discovery demo with a Node API. New appointments are stored in PostgreSQL so the admin inbox can see bookings across devices. Video appointments use private Daily rooms when `DAILY_API_KEY` is configured.

Doctor cards show sample consultation fees in Indian rupees and demo hospital affiliations. Confirm real fees and hospital availability directly with a provider before booking.

## Local development

1. Copy `.env.example` to `.env`.
2. Set `DATABASE_URL` to a PostgreSQL database URL, choose a strong `ADMIN_PASSWORD`, and set a random `SESSION_SECRET` with at least 32 characters.
3. Set `DAILY_API_KEY` from your Daily account to enable private video rooms.
4. Run:

```sh
npm install
npm run dev
```

The development command starts the API and Vite. The API creates the appointments table on startup. Bookings are saved even when Daily is not configured. Video rooms are created by an admin from the inbox after `DAILY_API_KEY` is set.

Patients can view bookings on the device used to make them. Admins can view all bookings after signing in. The admin inbox includes a doctor join link for each ready video appointment.

## Deploy on Render

The existing Static Site cannot run the API. Create a **Web Service** from this repository and connect a Render PostgreSQL database:

- **Build command:** `npm install && npm run build`
- **Start command:** `npm start`
- **Environment:** Set `DATABASE_URL` from the PostgreSQL database, `ADMIN_USERNAME`, a strong `ADMIN_PASSWORD`, a random `SESSION_SECRET` (at least 32 characters), and `DAILY_API_KEY`.

The web service serves both the frontend and `/api` endpoints. It may have a different Render URL from the current Static Site; use the Web Service URL for the app. Keep all secrets in Render environment settings, never in the frontend or Git.

This is a demo, not a production-ready medical records system. Do not enter real patient information until privacy, security, access, and retention requirements have been reviewed.

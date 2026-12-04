import "dotenv/config";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import pg from "pg";
import { doctorsById } from "./src/doctors.js";

const { Pool } = pg;
const app = express();
const port = Number(process.env.PORT || 3001);
const databaseUrl = process.env.DATABASE_URL;
const adminUsername = process.env.ADMIN_USERNAME || "admin";
const adminPassword = process.env.ADMIN_PASSWORD;
const sessionSecret = process.env.SESSION_SECRET;
const dailyApiKey = process.env.DAILY_API_KEY;
const sessionCookie = "mediconnect_admin";
const sessionDurationSeconds = 8 * 60 * 60;
const appointmentDurationSeconds = 30 * 24 * 60 * 60;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!databaseUrl) throw new Error("DATABASE_URL must be configured before starting the API.");
if (!adminPassword) throw new Error("ADMIN_PASSWORD must be configured before starting the API.");
if (!sessionSecret || sessionSecret.length < 32) throw new Error("SESSION_SECRET must contain at least 32 characters.");

const pool = new Pool({ connectionString: databaseUrl });
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "20kb" }));

const rateLimitBuckets = new Map();
function rateLimit({ max, windowMs }) {
  return (req, res, next) => {
    const key = `${req.path}:${req.ip}`;
    const now = Date.now();
    const current = rateLimitBuckets.get(key);
    if (!current || now - current.startedAt >= windowMs) {
      rateLimitBuckets.set(key, { startedAt: now, count: 1 });
      return next();
    }
    if (current.count >= max) {
      return res.status(429).json({ error: "Too many requests. Please try again later." });
    }
    current.count += 1;
    return next();
  };
}

function requireSameOrigin(req, res, next) {
  if (process.env.NODE_ENV !== "production") return next();
  const origin = req.get("origin");
  if (origin) {
    let parsedOrigin;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      return res.status(403).json({ error: "Cross-origin requests are not allowed." });
    }
    const requestHost = (req.get("x-forwarded-host")?.split(",")[0].trim() || req.get("host"))?.toLowerCase();
    if (parsedOrigin.host.toLowerCase() !== requestHost || parsedOrigin.protocol !== `${req.protocol}:`) {
      return res.status(403).json({ error: "Cross-origin requests are not allowed." });
    }
  }
  return next();
}

function constantTimeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function signSession(username) {
  const payload = Buffer.from(JSON.stringify({
    username,
    expiresAt: Math.floor(Date.now() / 1000) + sessionDurationSeconds,
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", sessionSecret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function isAdminSession(req) {
  const cookie = req.headers.cookie?.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${sessionCookie}=`));
  if (!cookie) return false;
  const token = cookie.slice(sessionCookie.length + 1);
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  const expected = crypto.createHmac("sha256", sessionSecret).update(payload).digest("base64url");
  if (!constantTimeEqual(signature, expected)) return false;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return session.username === adminUsername && session.expiresAt > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function requireAdmin(req, res, next) {
  if (!isAdminSession(req)) return res.status(401).json({ error: "Sign in as an admin to continue." });
  return next();
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function text(value, maxLength) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= maxLength
    ? value.trim()
    : null;
}

function validId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function withToken(roomUrl, token) {
  if (!roomUrl || !token) return null;
  const joinUrl = new URL(roomUrl);
  joinUrl.searchParams.set("t", token);
  return joinUrl.toString();
}

function patientAppointment(row) {
  return {
    id: row.id,
    patientName: row.patient_name,
    patientEmail: row.patient_email,
    doctor: row.doctor_name,
    specialty: row.specialty,
    hospital: row.hospital,
    consultationFee: row.consultation_fee,
    date: row.visit_date,
    time: row.visit_time,
    type: row.consultation_type,
    status: row.status,
    videoRoomStatus: row.video_room_status,
    patientJoinUrl: withToken(row.daily_room_url, row.patient_meeting_token),
  };
}

function adminAppointment(row) {
  const { patientJoinUrl, ...appointment } = patientAppointment(row);
  return {
    ...appointment,
    doctorJoinUrl: withToken(row.daily_room_url, row.doctor_meeting_token),
  };
}

async function dailyRequest(endpoint, options = {}) {
  const response = await fetch(`https://api.daily.co/v1${endpoint}`, {
    method: options.method || "GET",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Bearer ${dailyApiKey}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`Daily API request failed with status ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return body;
}

async function provisionDailyRoom(appointment) {
  if (!dailyApiKey) return { status: "not_configured" };

  const roomName = `mc-${appointment.id.replaceAll("-", "")}`;
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + appointmentDurationSeconds;
  let room;
  try {
    room = await dailyRequest(`/rooms/${encodeURIComponent(roomName)}`);
  } catch (error) {
    if (error.status !== 404) throw error;
    room = await dailyRequest("/rooms", {
      method: "POST",
      body: {
        name: roomName,
        privacy: "private",
        properties: {
          exp: expiresAt,
          max_participants: 2,
          enable_prejoin_ui: true,
        },
      },
    });
  }

  const createMeetingToken = async (name, isOwner) => {
    const result = await dailyRequest("/meeting-tokens", {
      method: "POST",
      body: {
        properties: {
          room_name: roomName,
          user_name: name,
          is_owner: isOwner,
          nbf: now - 60,
          exp: expiresAt,
        },
      },
    });
    return result.token;
  };

  const [patientToken, doctorToken] = await Promise.all([
    createMeetingToken(appointment.patient_name, false),
    createMeetingToken(appointment.doctor_name, true),
  ]);
  return {
    status: "ready",
    roomUrl: room.url,
    patientToken,
    doctorToken,
  };
}

async function saveDailyRoom(appointment) {
  const room = await provisionDailyRoom(appointment);
  if (room.status === "not_configured") {
    await pool.query("UPDATE appointments SET video_room_status = $1 WHERE id = $2", [room.status, appointment.id]);
    return room.status;
  }
  await pool.query(
    `UPDATE appointments
     SET daily_room_url = $1, patient_meeting_token = $2, doctor_meeting_token = $3, video_room_status = $4
     WHERE id = $5`,
    [room.roomUrl, room.patientToken, room.doctorToken, room.status, appointment.id],
  );
  return room.status;
}

app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    return res.json({ ok: true, database: "connected", dailyConfigured: Boolean(dailyApiKey) });
  } catch (error) {
    console.error("Health check database query failed:", error.message);
    return res.status(503).json({ ok: false, database: "unavailable", dailyConfigured: Boolean(dailyApiKey) });
  }
});

app.post("/api/appointments", requireSameOrigin, rateLimit({ max: 10, windowMs: 60 * 60 * 1000 }), async (req, res) => {
  const doctor = doctorsById.get(req.body?.doctorId);
  const patientName = text(req.body?.patientName, 120);
  const patientEmail = text(req.body?.patientEmail, 254)?.toLowerCase();
  const date = text(req.body?.date, 80);
  const time = text(req.body?.time, 40);
  const type = req.body?.type;

  if (!doctor || !patientName || !patientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail) || !date || !time || !["Video call", "In person"].includes(type)) {
    return res.status(400).json({ error: "Check the doctor, contact details, date, time, and consultation type." });
  }

  const id = crypto.randomUUID();
  const accessToken = crypto.randomBytes(32).toString("base64url");
  let appointment;
  try {
    const result = await pool.query(
      `INSERT INTO appointments
        (id, patient_name, patient_email, doctor_id, doctor_name, specialty, hospital, consultation_fee,
         visit_date, visit_time, consultation_type, status, patient_token_hash, video_room_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Confirmed', $12, $13)
       RETURNING *`,
      [
        id,
        patientName,
        patientEmail,
        doctor.id,
        doctor.name,
        doctor.specialty,
        doctor.hospital,
        doctor.consultationFee,
        date,
        time,
        type,
        sha256(accessToken),
        type === "Video call" ? "pending" : "not_applicable",
      ],
    );
    appointment = result.rows[0];
  } catch (error) {
    console.error("Appointment insert failed:", error.message);
    return res.status(503).json({ error: "Booking storage is unavailable. Please try again." });
  }

  return res.status(201).json({ appointment: patientAppointment(appointment), accessToken });
});

app.post("/api/patient/appointments", rateLimit({ max: 60, windowMs: 60 * 60 * 1000 }), async (req, res) => {
  const tokens = req.body?.accessTokens;
  if (!Array.isArray(tokens) || tokens.length > 50 || tokens.some((token) => typeof token !== "string" || token.length > 100)) {
    return res.status(400).json({ error: "Invalid patient access tokens." });
  }
  if (tokens.length === 0) return res.json({ appointments: [] });
  const hashes = [...new Set(tokens.map(sha256))];
  try {
    const result = await pool.query(
      "SELECT * FROM appointments WHERE patient_token_hash = ANY($1::text[]) ORDER BY created_at DESC",
      [hashes],
    );
    return res.json({ appointments: result.rows.map(patientAppointment) });
  } catch (error) {
    console.error("Patient appointment query failed:", error.message);
    return res.status(503).json({ error: "Appointments are unavailable. Please try again." });
  }
});

app.post("/api/patient/appointments/:id/cancel", requireSameOrigin, async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid appointment id." });
  const tokens = req.body?.accessTokens;
  if (!Array.isArray(tokens) || tokens.length > 50 || tokens.some((token) => typeof token !== "string" || token.length > 100)) {
    return res.status(400).json({ error: "Invalid patient access tokens." });
  }
  try {
    const hashes = [...new Set(tokens.map(sha256))];
    const result = await pool.query(
      `UPDATE appointments SET status = 'Cancelled'
       WHERE id = $1 AND patient_token_hash = ANY($2::text[]) AND status = 'Confirmed'
       RETURNING *`,
      [req.params.id, hashes],
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Appointment not found or can no longer be cancelled." });
    return res.json({ appointment: patientAppointment(result.rows[0]) });
  } catch (error) {
    console.error("Patient appointment cancellation failed:", error.message);
    return res.status(503).json({ error: "Could not cancel this booking. Please try again." });
  }
});

app.get("/api/admin/session", (req, res) => res.json({ authenticated: isAdminSession(req) }));

app.post("/api/admin/login", requireSameOrigin, rateLimit({ max: 8, windowMs: 15 * 60 * 1000 }), (req, res) => {
  const username = text(req.body?.username, 100);
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!username || !constantTimeEqual(username, adminUsername) || !constantTimeEqual(password, adminPassword)) {
    return res.status(401).json({ error: "That username or password doesn't match the admin account." });
  }
  const token = signSession(username);
  const secure = req.secure ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${sessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionDurationSeconds}${secure}`);
  return res.json({ authenticated: true });
});

app.post("/api/admin/logout", requireSameOrigin, requireAdmin, (req, res) => {
  const secure = req.secure ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${sessionCookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);
  return res.json({ authenticated: false });
});

app.get("/api/admin/appointments", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM appointments ORDER BY created_at DESC");
    return res.json({ appointments: result.rows.map(adminAppointment) });
  } catch (error) {
    console.error("Admin appointment query failed:", error.message);
    return res.status(503).json({ error: "Bookings are unavailable. Please try again." });
  }
});

app.patch("/api/admin/appointments/:id/status", requireSameOrigin, requireAdmin, async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid appointment id." });
  const status = req.body?.status;
  if (!["Confirmed", "Completed", "Cancelled"].includes(status)) {
    return res.status(400).json({ error: "Choose a valid appointment status." });
  }
  try {
    const result = await pool.query(
      "UPDATE appointments SET status = $1 WHERE id = $2 RETURNING *",
      [status, req.params.id],
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Appointment not found." });
    return res.json({ appointment: adminAppointment(result.rows[0]) });
  } catch (error) {
    console.error("Appointment status update failed:", error.message);
    return res.status(503).json({ error: "Could not update this booking. Please try again." });
  }
});

app.post("/api/admin/appointments/:id/video-room", requireSameOrigin, requireAdmin, async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid appointment id." });
  if (!dailyApiKey) return res.status(503).json({ error: "Set DAILY_API_KEY in the server environment before creating video rooms." });
  try {
    const found = await pool.query("SELECT * FROM appointments WHERE id = $1", [req.params.id]);
    const appointment = found.rows[0];
    if (!appointment) return res.status(404).json({ error: "Appointment not found." });
    if (appointment.consultation_type !== "Video call") return res.status(400).json({ error: "Only video appointments can have a video room." });
    await saveDailyRoom(appointment);
    const updated = await pool.query("SELECT * FROM appointments WHERE id = $1", [appointment.id]);
    return res.json({ appointment: adminAppointment(updated.rows[0]) });
  } catch (error) {
    console.error(`Admin video room creation failed for appointment ${req.params.id}:`, error.message);
    return res.status(502).json({ error: "Daily could not create the video room. Check the Daily API key and try again." });
  }
});

app.use("/api", (req, res) => res.status(404).json({ error: "API endpoint not found." }));
app.use(express.static(path.join(__dirname, "dist")));
app.get(/.*/, (req, res) => res.sendFile(path.join(__dirname, "dist", "index.html")));

app.use((error, req, res, next) => {
  console.error("Unhandled API error:", error.message);
  if (res.headersSent) return next(error);
  if (error.status === 400) return res.status(400).json({ error: "Invalid request body." });
  return res.status(500).json({ error: "An unexpected server error occurred." });
});

async function start() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS appointments (
      id UUID PRIMARY KEY,
      patient_name TEXT NOT NULL,
      patient_email TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      doctor_name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      hospital TEXT NOT NULL,
      consultation_fee INTEGER NOT NULL,
      visit_date TEXT NOT NULL,
      visit_time TEXT NOT NULL,
      consultation_type TEXT NOT NULL CHECK (consultation_type IN ('Video call', 'In person')),
      status TEXT NOT NULL DEFAULT 'Confirmed' CHECK (status IN ('Confirmed', 'Completed', 'Cancelled')),
      patient_token_hash TEXT NOT NULL UNIQUE,
      video_room_status TEXT NOT NULL,
      daily_room_url TEXT,
      patient_meeting_token TEXT,
      doctor_meeting_token TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  app.listen(port, "0.0.0.0", () => {
    console.log(`MediConnect server listening on port ${port}.`);
    if (!dailyApiKey) console.warn("DAILY_API_KEY is not configured; video rooms will remain unavailable.");
  });
}

start().catch((error) => {
  console.error("Could not start MediConnect server:", error.message);
  process.exitCode = 1;
});

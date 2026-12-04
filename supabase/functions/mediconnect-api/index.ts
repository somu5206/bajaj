import { doctorsById } from "../_shared/doctors.js";

const encoder = new TextEncoder();
const functionName = "mediconnect-api";
const sessionDurationSeconds = 4 * 60 * 60;
const appointmentDurationSeconds = 30 * 24 * 60 * 60;
const rateLimitBuckets = new Map<string, { startedAt: number; count: number }>();
let requestsSinceRateLimitCleanup = 0;
const adminUsername = Deno.env.get("ADMIN_USERNAME") || "admin";
const adminPassword = Deno.env.get("ADMIN_PASSWORD");
const sessionSecret = Deno.env.get("SESSION_SECRET");
const dailyApiKey = Deno.env.get("DAILY_API_KEY");
const supabaseUrl = Deno.env.get("SUPABASE_URL")?.replace(/\/+$/, "");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const allowedOrigins = new Set(
  (Deno.env.get("APP_ORIGINS") || "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);
const sessionKeyPromise = sessionSecret
  ? crypto.subtle.importKey("raw", encoder.encode(sessionSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  : null;

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeText(value: string) {
  return base64Url(encoder.encode(value));
}

function jsonResponse(req: Request, status: number, data: unknown) {
  const origin = req.headers.get("origin");
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  });
  if (origin && allowedOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info, x-admin-session");
    headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function isAllowedOrigin(req: Request) {
  const origin = req.headers.get("origin");
  return !origin || allowedOrigins.has(origin);
}

function limited(key: string, max: number, windowMs: number, now = Date.now()) {
  const current = rateLimitBuckets.get(key);
  if (!current || now - current.startedAt >= windowMs) {
    rateLimitBuckets.set(key, { startedAt: now, count: 1 });
    requestsSinceRateLimitCleanup += 1;
    if (requestsSinceRateLimitCleanup >= 500) {
      for (const [bucketKey, bucket] of rateLimitBuckets) {
        if (now - bucket.startedAt >= 60 * 60 * 1000) rateLimitBuckets.delete(bucketKey);
      }
      requestsSinceRateLimitCleanup = 0;
    }
    return false;
  }
  if (current.count >= max) return true;
  current.count += 1;
  return false;
}

function clientAddress(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
}

async function sha256(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string) {
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  if (leftBytes.length !== rightBytes.length) return false;
  let difference = 0;
  for (let index = 0; index < leftBytes.length; index += 1) difference |= leftBytes[index] ^ rightBytes[index];
  return difference === 0;
}

function text(value: unknown, maxLength: number) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= maxLength
    ? value.trim()
    : null;
}

function validId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function withToken(roomUrl: string | null, token: string | null) {
  if (!roomUrl || !token) return null;
  const joinUrl = new URL(roomUrl);
  joinUrl.searchParams.set("t", token);
  return joinUrl.toString();
}

function patientAppointment(row: Record<string, unknown>) {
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
    patientJoinUrl: withToken(row.daily_room_url as string | null, row.patient_meeting_token as string | null),
  };
}

function adminAppointment(row: Record<string, unknown>) {
  const { patientJoinUrl: _patientJoinUrl, ...appointment } = patientAppointment(row);
  return {
    ...appointment,
    doctorJoinUrl: withToken(row.daily_room_url as string | null, row.doctor_meeting_token as string | null),
  };
}

function routePath(req: Request) {
  const pathname = new URL(req.url).pathname.replace(/^\/functions\/v1\//, "/");
  const marker = `/${functionName}`;
  if (pathname === marker) return "/";
  return pathname.startsWith(`${marker}/`) ? pathname.slice(marker.length) : pathname;
}

async function requestBody(req: Request) {
  const rawBody = await req.text();
  if (rawBody.length > 20_000) throw new Error("Request body is too large.");
  if (!rawBody) return {};
  try {
    return JSON.parse(rawBody);
  } catch {
    throw new Error("Invalid request body.");
  }
}

async function databaseRequest(
  query: string,
  options: { method?: string; body?: unknown; prefer?: string } = {},
) {
  if (!supabaseUrl || !serviceRoleKey) throw new Error("Supabase database credentials are not configured.");
  const response = await fetch(`${supabaseUrl}/rest/v1/appointments${query}`, {
    method: options.method || "GET",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(options.prefer ? { Prefer: options.prefer } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(10000),
  });
  const responseText = await response.text();
  if (!response.ok) {
    console.error("Supabase database request failed:", response.status, responseText.slice(0, 500));
    throw new Error("Booking storage is unavailable.");
  }
  return responseText ? JSON.parse(responseText) : null;
}

async function signSession(username: string) {
  if (!sessionKeyPromise) throw new Error("SESSION_SECRET is not configured.");
  const payload = encodeText(JSON.stringify({
    username,
    expiresAt: Math.floor(Date.now() / 1000) + sessionDurationSeconds,
  }));
  const key = await sessionKeyPromise;
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
  return `${payload}.${base64Url(signature)}`;
}

async function isAdminSession(req: Request) {
  const token = req.headers.get("x-admin-session");
  if (!token || !sessionKeyPromise) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  try {
    const key = await sessionKeyPromise;
    const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
    if (!constantTimeEqual(signature, base64Url(expected))) return false;
    let encodedPayload = payload.replace(/-/g, "+").replace(/_/g, "/");
    encodedPayload += "=".repeat((4 - encodedPayload.length % 4) % 4);
    const decodedBytes = Uint8Array.from(atob(encodedPayload), (character) => character.charCodeAt(0));
    const decoded = new TextDecoder().decode(decodedBytes);
    const session = JSON.parse(decoded);
    return session.username === adminUsername && session.expiresAt > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

async function dailyRequest(endpoint: string, options: { method?: string; body?: unknown } = {}) {
  if (!dailyApiKey) throw new Error("DAILY_API_KEY is not configured.");
  const response = await fetch(`https://api.daily.co/v1${endpoint}`, {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${dailyApiKey}`,
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`Daily API request failed with status ${response.status}.`) as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  return result;
}

async function provisionDailyRoom(appointment: Record<string, unknown>) {
  if (!dailyApiKey) throw new Error("DAILY_API_KEY is not configured.");
  const id = String(appointment.id);
  const roomName = `mc-${id.replaceAll("-", "")}`;
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + appointmentDurationSeconds;
  let room: Record<string, unknown>;
  try {
    room = await dailyRequest(`/rooms/${encodeURIComponent(roomName)}`);
  } catch (error) {
    if (!(error instanceof Error) || (error as Error & { status?: number }).status !== 404) throw error;
    room = await dailyRequest("/rooms", {
      method: "POST",
      body: {
        name: roomName,
        privacy: "private",
        properties: { exp: expiresAt, max_participants: 2, enable_prejoin_ui: true },
      },
    });
  }

  const createMeetingToken = async (name: string, isOwner: boolean) => {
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
    return result.token as string;
  };
  const [patientToken, doctorToken] = await Promise.all([
    createMeetingToken(String(appointment.patient_name), false),
    createMeetingToken(String(appointment.doctor_name), true),
  ]);
  return {
    daily_room_url: room.url as string,
    patient_meeting_token: patientToken,
    doctor_meeting_token: doctorToken,
    video_room_status: "ready",
  };
}

async function adminRequired(req: Request) {
  return isAdminSession(req);
}

async function handleRequest(req: Request) {
  if (!isAllowedOrigin(req)) return new Response("Origin not allowed.", { status: 403 });
  if (req.method === "OPTIONS") return jsonResponse(req, 200, { ok: true });

  const path = routePath(req);
  const address = clientAddress(req);
  if ((path === "/api/appointments" && req.method === "POST") &&
      limited(`${address}:/api/appointments`, 10, 60 * 60 * 1000)) {
    return jsonResponse(req, 429, { error: "Too many booking attempts. Please try again later." });
  }
  if ((path === "/api/admin/login" && req.method === "POST") &&
      limited(`${address}:/api/admin/login`, 8, 15 * 60 * 1000)) {
    return jsonResponse(req, 429, { error: "Too many sign-in attempts. Please try again later." });
  }
  if (path === "/api/patient/appointments" && req.method === "POST" &&
      limited(`${address}:/api/patient/appointments`, 600, 60 * 60 * 1000)) {
    return jsonResponse(req, 429, { error: "Too many requests. Please try again later." });
  }

  if (path === "/api/health" && req.method === "GET") {
    try {
      await databaseRequest("?select=id&limit=1");
      return jsonResponse(req, 200, { ok: true, database: "connected", dailyConfigured: Boolean(dailyApiKey) });
    } catch (error) {
      console.error("Health check failed:", error);
      return jsonResponse(req, 503, { ok: false, database: "unavailable", dailyConfigured: Boolean(dailyApiKey) });
    }
  }

  if (path === "/api/appointments" && req.method === "POST") {
    let body;
    try {
      body = await requestBody(req);
    } catch (error) {
      return jsonResponse(req, 400, { error: error instanceof Error ? error.message : "Invalid request body." });
    }
    const doctor = doctorsById.get(body?.doctorId);
    const patientName = text(body?.patientName, 120);
    const patientEmail = text(body?.patientEmail, 254)?.toLowerCase();
    const date = text(body?.date, 80);
    const time = text(body?.time, 40);
    const type = body?.type;
    if (!doctor || !patientName || !patientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail) ||
        !date || !time || !["Video call", "In person"].includes(type)) {
      return jsonResponse(req, 400, { error: "Check the doctor, contact details, date, time, and consultation type." });
    }
    const accessTokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const accessToken = base64Url(accessTokenBytes);
    const record = {
      id: crypto.randomUUID(),
      patient_name: patientName,
      patient_email: patientEmail,
      doctor_id: doctor.id,
      doctor_name: doctor.name,
      specialty: doctor.specialty,
      hospital: doctor.hospital,
      consultation_fee: doctor.consultationFee,
      visit_date: date,
      visit_time: time,
      consultation_type: type,
      status: "Requested",
      patient_token_hash: await sha256(accessToken),
      video_room_status: type === "Video call" ? "pending" : "not_applicable",
    };
    try {
      const rows = await databaseRequest("?select=*", {
        method: "POST",
        body: record,
        prefer: "return=representation",
      });
      return jsonResponse(req, 201, { appointment: patientAppointment(rows[0]), accessToken });
    } catch (error) {
      console.error("Appointment insert failed:", error);
      return jsonResponse(req, 503, { error: "Booking storage is unavailable. Please try again." });
    }
  }

  if (path === "/api/patient/appointments" && req.method === "POST") {
    let body;
    try {
      body = await requestBody(req);
    } catch (error) {
      return jsonResponse(req, 400, { error: error instanceof Error ? error.message : "Invalid request body." });
    }
    const tokens = body?.accessTokens;
    if (!Array.isArray(tokens) || tokens.length > 50 ||
        tokens.some((token: unknown) => typeof token !== "string" || token.length > 100)) {
      return jsonResponse(req, 400, { error: "Invalid patient access tokens." });
    }
    if (tokens.length === 0) return jsonResponse(req, 200, { appointments: [] });
    try {
      const hashes = [...new Set(await Promise.all(tokens.map((token: string) => sha256(token))))];
      const rows = await databaseRequest(`?select=*&patient_token_hash=in.(${hashes.join(",")})&order=created_at.desc`);
      return jsonResponse(req, 200, { appointments: rows.map(patientAppointment) });
    } catch (error) {
      console.error("Patient appointment query failed:", error);
      return jsonResponse(req, 503, { error: "Appointments are unavailable. Please try again." });
    }
  }

  const cancelMatch = path.match(/^\/api\/patient\/appointments\/([^/]+)\/cancel$/);
  if (cancelMatch && req.method === "POST") {
    const id = cancelMatch[1];
    if (!validId(id)) return jsonResponse(req, 400, { error: "Invalid appointment id." });
    let body;
    try {
      body = await requestBody(req);
    } catch (error) {
      return jsonResponse(req, 400, { error: error instanceof Error ? error.message : "Invalid request body." });
    }
    const tokens = body?.accessTokens;
    if (!Array.isArray(tokens) || tokens.length > 50 ||
        tokens.some((token: unknown) => typeof token !== "string" || token.length > 100)) {
      return jsonResponse(req, 400, { error: "Invalid patient access tokens." });
    }
    try {
      const hashes = [...new Set(await Promise.all(tokens.map((token: string) => sha256(token))))];
      const rows = await databaseRequest(
        `?id=eq.${id}&patient_token_hash=in.(${hashes.join(",")})&status=in.(Requested,Confirmed)&select=*`,
        { method: "PATCH", body: { status: "Cancelled" }, prefer: "return=representation" },
      );
      if (!rows[0]) return jsonResponse(req, 404, { error: "Appointment not found or can no longer be cancelled." });
      return jsonResponse(req, 200, { appointment: patientAppointment(rows[0]) });
    } catch (error) {
      console.error("Patient appointment cancellation failed:", error);
      return jsonResponse(req, 503, { error: "Could not cancel this booking. Please try again." });
    }
  }

  if (path === "/api/admin/session" && req.method === "GET") {
    return jsonResponse(req, 200, { authenticated: await isAdminSession(req) });
  }

  if (path === "/api/admin/login" && req.method === "POST") {
    let body;
    try {
      body = await requestBody(req);
    } catch (error) {
      return jsonResponse(req, 400, { error: error instanceof Error ? error.message : "Invalid request body." });
    }
    const username = text(body?.username, 100);
    const password = typeof body?.password === "string" ? body.password : "";
    if (!adminPassword || !sessionSecret || sessionSecret.length < 32) {
      return jsonResponse(req, 503, { error: "Admin authentication is not configured correctly." });
    }
    if (!username || !constantTimeEqual(username, adminUsername) || !constantTimeEqual(password, adminPassword)) {
      return jsonResponse(req, 401, { error: "That username or password doesn't match the admin account." });
    }
    return jsonResponse(req, 200, { authenticated: true, sessionToken: await signSession(username) });
  }

  if (path === "/api/admin/logout" && req.method === "POST") {
    return jsonResponse(req, 200, { authenticated: false });
  }

  if (path === "/api/admin/appointments" && req.method === "GET") {
    if (!await adminRequired(req)) return jsonResponse(req, 401, { error: "Sign in as an admin to continue." });
    try {
      const rows = await databaseRequest("?select=*&order=created_at.desc");
      return jsonResponse(req, 200, { appointments: rows.map(adminAppointment) });
    } catch (error) {
      console.error("Admin appointment query failed:", error);
      return jsonResponse(req, 503, { error: "Bookings are unavailable. Please try again." });
    }
  }

  const statusMatch = path.match(/^\/api\/admin\/appointments\/([^/]+)\/status$/);
  if (statusMatch && req.method === "PATCH") {
    if (!await adminRequired(req)) return jsonResponse(req, 401, { error: "Sign in as an admin to continue." });
    const id = statusMatch[1];
    if (!validId(id)) return jsonResponse(req, 400, { error: "Invalid appointment id." });
    let body;
    try {
      body = await requestBody(req);
    } catch (error) {
      return jsonResponse(req, 400, { error: error instanceof Error ? error.message : "Invalid request body." });
    }
    const status = body?.status;
    if (!["Requested", "Confirmed", "Completed", "Cancelled"].includes(status)) {
      return jsonResponse(req, 400, { error: "Choose a valid appointment status." });
    }
    try {
      const rows = await databaseRequest(`?id=eq.${id}&select=*`, {
        method: "PATCH",
        body: { status },
        prefer: "return=representation",
      });
      if (!rows[0]) return jsonResponse(req, 404, { error: "Appointment not found." });
      return jsonResponse(req, 200, { appointment: adminAppointment(rows[0]) });
    } catch (error) {
      console.error("Appointment status update failed:", error);
      return jsonResponse(req, 503, { error: "Could not update this booking. Please try again." });
    }
  }

  const roomMatch = path.match(/^\/api\/admin\/appointments\/([^/]+)\/video-room$/);
  if (roomMatch && req.method === "POST") {
    if (!await adminRequired(req)) return jsonResponse(req, 401, { error: "Sign in as an admin to continue." });
    const id = roomMatch[1];
    if (!validId(id)) return jsonResponse(req, 400, { error: "Invalid appointment id." });
    if (!dailyApiKey) return jsonResponse(req, 503, { error: "Set DAILY_API_KEY in Supabase Function Secrets before creating video rooms." });
    try {
      const found = await databaseRequest(`?id=eq.${id}&select=*&limit=1`);
      const appointment = found[0];
      if (!appointment) return jsonResponse(req, 404, { error: "Appointment not found." });
      if (appointment.consultation_type !== "Video call") {
        return jsonResponse(req, 400, { error: "Only video appointments can have a video room." });
      }
      const room = await provisionDailyRoom(appointment);
      const rows = await databaseRequest(`?id=eq.${id}&select=*`, {
        method: "PATCH",
        body: room,
        prefer: "return=representation",
      });
      return jsonResponse(req, 200, { appointment: adminAppointment(rows[0]) });
    } catch (error) {
      console.error(`Admin video room creation failed for appointment ${id}:`, error);
      return jsonResponse(req, 502, { error: "Daily could not create the video room. Check the Daily API key and try again." });
    }
  }

  if (path.startsWith("/api/")) return jsonResponse(req, 404, { error: "API endpoint not found." });
  return jsonResponse(req, 404, { error: "Function endpoint not found." });
}

Deno.serve(async (req) => {
  try {
    return await handleRequest(req);
  } catch (error) {
    console.error("Unhandled MediConnect API error:", error);
    if (!isAllowedOrigin(req)) return new Response("Origin not allowed.", { status: 403 });
    return jsonResponse(req, 500, { error: "An unexpected server error occurred." });
  }
});

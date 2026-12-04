import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Activity,
  CalendarDays,
  ClipboardList,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Heart,
  HeartPulse,
  Hospital,
  Mail,
  MapPin,
  Menu,
  Mic,
  MicOff,
  Plus,
  PhoneOff,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Video,
  X,
} from "lucide-react";
import {
  ArcElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import { Line } from "react-chartjs-2";
import { doctors } from "./doctors.js";

ChartJS.register(ArcElement, CategoryScale, Filler, Legend, LinearScale, LineElement, PointElement, Tooltip);

const specialties = [
  { icon: HeartPulse, label: "Cardiology", count: "Hospital-listed profiles", tint: "teal" },
  { icon: Activity, label: "Gastroenterology", count: "Hospital-listed profiles", tint: "blue" },
  { icon: Sparkles, label: "Endocrinology", count: "Hospital-listed profiles", tint: "violet" },
  { icon: Heart, label: "Pulmonology", count: "Hospital-listed profiles", tint: "rose" },
];

const specialtyAliases = {
  "Cardiac surgeon": "cardiology cardiac heart",
  Gastroenterologist: "gastroenterology digestive",
  Endocrinologist: "endocrinology diabetes",
  Pulmonologist: "pulmonology respiratory lung",
};

const formatINR = (amount) => new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
}).format(amount);

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/+$/, "");
const supabasePublicKey = import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const cloudConfigured = Boolean(supabaseUrl && supabasePublicKey);
const localAppointmentsKey = "mediconnect-appointments";
const localAdminCredentials = { username: "admin", password: "care2026-demo" };

function localPatientAppointment(appointment) {
  const { patientAccessToken, ...result } = appointment;
  return {
    ...result,
    videoRoomStatus: result.videoRoomStatus || (result.type === "Video call" ? "local_preview" : "not_applicable"),
    patientJoinUrl: null,
  };
}

async function localDemoRequest(path, { method = "GET", body } = {}) {
  const storedAppointments = readStored(localAppointmentsKey, []);
  const appointments = Array.isArray(storedAppointments) ? storedAppointments : [];
  const hasAdminSession = window.sessionStorage.getItem("mediconnect-admin-session") === "local-demo-session";

  if (path === "/api/appointments" && method === "POST") {
    const doctor = doctors.find((item) => item.id === body?.doctorId);
    const patientName = typeof body?.patientName === "string" ? body.patientName.trim() : "";
    const patientEmail = typeof body?.patientEmail === "string" ? body.patientEmail.trim().toLowerCase() : "";
    if (!doctor || !patientName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail) ||
        !body?.date || !body?.time || !["Video call", "In person"].includes(body?.type)) {
      throw new Error("Check the doctor and your contact details.");
    }
    const accessToken = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    const appointment = {
      id: crypto.randomUUID(),
      patientName,
      patientEmail,
      doctor: doctor.name,
      specialty: doctor.specialty,
      hospital: doctor.hospital,
      consultationFee: doctor.consultationFee,
      date: body.date,
      time: body.time,
      type: body.type,
      status: "Requested",
      videoRoomStatus: body.type === "Video call" ? "local_preview" : "not_applicable",
      patientAccessToken: accessToken,
    };
    window.localStorage.setItem(localAppointmentsKey, JSON.stringify([appointment, ...appointments]));
    return { appointment: localPatientAppointment(appointment), accessToken };
  }

  if (path === "/api/patient/appointments" && method === "POST") {
    const tokens = body?.accessTokens;
    if (!Array.isArray(tokens)) throw new Error("Invalid patient access tokens.");
    const email = typeof body?.patientEmail === "string" ? body.patientEmail.toLowerCase() : "";
    return {
      appointments: appointments
        .filter((appointment) => tokens.includes(appointment.patientAccessToken) ||
          (!appointment.patientAccessToken && email && appointment.patientEmail?.toLowerCase() === email))
        .map(localPatientAppointment),
    };
  }

  const cancelMatch = path.match(/^\/api\/patient\/appointments\/([^/]+)\/cancel$/);
  if (cancelMatch && method === "POST") {
    const tokens = body?.accessTokens;
    const email = typeof body?.patientEmail === "string" ? body.patientEmail.toLowerCase() : "";
    const index = appointments.findIndex((appointment) =>
      appointment.id === cancelMatch[1] &&
      (tokens?.includes(appointment.patientAccessToken) ||
        (!appointment.patientAccessToken && email && appointment.patientEmail?.toLowerCase() === email)) &&
      ["Requested", "Confirmed"].includes(appointment.status));
    if (index < 0) throw new Error("Appointment not found or can no longer be cancelled.");
    appointments[index] = { ...appointments[index], status: "Cancelled" };
    window.localStorage.setItem(localAppointmentsKey, JSON.stringify(appointments));
    return { appointment: localPatientAppointment(appointments[index]) };
  }

  if (path === "/api/admin/login" && method === "POST") {
    if (body?.username !== localAdminCredentials.username || body?.password !== localAdminCredentials.password) {
      throw new Error("That username or password doesn't match the local demo admin account.");
    }
    return { authenticated: true, sessionToken: "local-demo-session" };
  }

  if (path === "/api/admin/logout" && method === "POST") return { authenticated: false };

  if (path === "/api/admin/appointments" && method === "GET") {
    if (!hasAdminSession) throw new Error("Sign in as the local demo admin to continue.");
    return {
      appointments: appointments.map((appointment) => {
        const { patientAccessToken, patientJoinUrl, ...result } = appointment;
        return { ...result, doctorJoinUrl: null };
      }),
    };
  }

  const statusMatch = path.match(/^\/api\/admin\/appointments\/([^/]+)\/status$/);
  if (statusMatch && method === "PATCH") {
    if (!hasAdminSession) throw new Error("Sign in as the local demo admin to continue.");
    if (!["Requested", "Confirmed", "Completed", "Cancelled"].includes(body?.status)) throw new Error("Choose a valid appointment status.");
    const index = appointments.findIndex((appointment) => appointment.id === statusMatch[1]);
    if (index < 0) throw new Error("Appointment not found.");
    appointments[index] = { ...appointments[index], status: body.status };
    window.localStorage.setItem(localAppointmentsKey, JSON.stringify(appointments));
    const { patientAccessToken, ...result } = appointments[index];
    return { appointment: { ...result, doctorJoinUrl: null } };
  }

  if (path === "/api/health" && method === "GET") {
    return { ok: true, database: "local-demo", dailyConfigured: false };
  }
  throw new Error("This action is unavailable in local demo mode.");
}

async function apiRequest(path, { method = "GET", body } = {}) {
  if (!supabaseUrl || !supabasePublicKey) {
    return localDemoRequest(path, { method, body });
  }
  const headers = new Headers({
    apikey: supabasePublicKey,
    Authorization: `Bearer ${supabasePublicKey}`,
  });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const adminSession = window.sessionStorage.getItem("mediconnect-admin-session");
  if (adminSession) headers.set("x-admin-session", adminSession);
  const response = await fetch(`${supabaseUrl}/functions/v1/mediconnect-api${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || `Request failed (${response.status}).`);
  if (!result) throw new Error("The server returned an invalid response.");
  return result;
}

const hospitals = [
  {
    id: "aiims-new-delhi",
    name: "All India Institute of Medical Sciences",
    city: "New Delhi",
    category: "Public medical institute",
    description: "A public medical institute and hospital located in New Delhi.",
    image: "/images/aiims-hospital.jpg",
    imageAlt: "Entrance area of AIIMS New Delhi in 2021",
    photoCredit: "Sumita Roy Dutta · Wikimedia Commons · CC BY-SA 4.0",
  },
  {
    id: "medanta-gurugram",
    name: "Medanta - The Medicity",
    city: "Gurugram, Haryana",
    category: "Multispecialty hospital",
    description: "A multispecialty hospital located in Gurugram, Haryana.",
    image: "/images/medanta-hospital.jpg",
    imageAlt: "Hospital room during a 2013 visit at Medanta, cropped to exclude a patient",
    photoCredit: "Prime Minister's Office, Government of India · 2013 · cropped · Wikimedia Commons · GODL-India",
  },
  {
    id: "narayana-health-bengaluru",
    name: "Narayana Health",
    city: "Bengaluru, Karnataka",
    category: "Hospital network",
    description: "MediConnect currently lists specialists associated with Mazumdar Shaw Medical Centre in Bengaluru.",
    image: "/images/narayana-hospital.jpg",
    imageAlt: "Mazumdar Shaw Medical Centre in Narayana Health City, Bengaluru",
    photoCredit: "Paliwiki · Wikimedia Commons · CC BY-SA 4.0",
  },
  {
    id: "apollo-proton-cancer-centre",
    name: "Apollo Proton Cancer Centre",
    city: "Chennai, Tamil Nadu",
    category: "Cancer care centre",
    description: "A cancer care centre in Chennai, listed under Apollo Hospitals.",
    image: "/images/apollo-proton-cancer-centre.jpg",
    imageAlt: "Apollo Proton Cancer Centre building in Chennai",
    photoCredit: "HemanthOS · Wikimedia Commons · CC BY-SA 4.0",
  },
  {
    id: "tata-memorial-hospital",
    name: "Tata Memorial Hospital",
    city: "Mumbai, Maharashtra",
    category: "Cancer hospital",
    description: "A cancer hospital based in Mumbai, Maharashtra.",
    image: "/images/tata-memorial-hospital.jpg",
    imageAlt: "Homi Bhabha Block at Tata Memorial Hospital in Mumbai",
    photoCredit: "Reetesh Chaurasia · Wikimedia Commons · CC BY-SA 4.0",
  },
  {
    id: "cmc-vellore",
    name: "Christian Medical College, Vellore",
    city: "Vellore, Tamil Nadu",
    category: "Teaching hospital",
    description: "A teaching hospital and medical college based in Vellore, Tamil Nadu.",
    image: "/images/cmc-vellore.jpg",
    imageAlt: "Main hospital building at Christian Medical College, Vellore",
    photoCredit: "Lubap · Wikimedia Commons · CC BY 3.0",
  },
];

const indiaDestinations = [
  {
    name: "Kerala Backwaters",
    city: "Alappuzha, Kerala",
    description: "Cruise quiet canals lined with palms and village life.",
    image: "/images/kerala-backwaters.jpg",
    imageAlt: "Backwaters near Nedumudy in Kerala",
    credit: "Ingo Mehling · CC BY-SA 4.0 · Wikimedia Commons",
  },
  {
    name: "Goa Coast",
    city: "Mandrem, Goa",
    description: "Relax along the coast, beaches, and river estuaries.",
    image: "/images/goa-coast.jpg",
    imageAlt: "Mandrem Beach and river in Goa",
    credit: "Vyacheslav Argenberg · CC BY 4.0 · Wikimedia Commons",
  },
  {
    name: "Pahalgam Valley",
    city: "Jammu and Kashmir",
    description: "Explore Himalayan landscapes and the Lidder Valley.",
    image: "/images/pahalgam-valley.jpg",
    imageAlt: "Lidder Valley near Pahalgam in Jammu and Kashmir",
    credit: "KennyOMG · CC BY-SA 3.0 · Wikimedia Commons",
  },
];

const readStored = (key, fallback) => {
  try {
    const value = window.localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
};

const formatVisitDate = (offset) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
  if (offset === 0) return `Today, ${monthDay}`;
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(date);
  return `${weekday}, ${monthDay}`;
};

function Logo({ onClick }) {
  return (
    <button className="brand" onClick={onClick} aria-label="MediConnect home">
      <span className="brand-mark"><Plus size={20} strokeWidth={3} /></span>
      <span>Medi<span className="brand-light">Connect</span></span>
    </button>
  );
}

function SectionHeading({ eyebrow, title, description, action }) {
  return (
    <div className="section-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}

function DemoModeNotice() {
  if (cloudConfigured) return null;
  return (
    <div className="local-mode-banner" role="status">
      Demo mode: requests stay in this browser. Video is a camera preview only; cloud setup alone does not connect a listed doctor.
    </div>
  );
}

function DoctorCard({ doctor, onBook, onVideo, onProfile }) {
  return (
    <article className="doctor-card">
      <div className={`doctor-image ${doctor.color}`}>
        {doctor.image ? <img src={doctor.image} alt={doctor.imageAlt || `${doctor.name} portrait`} /> : <span className="doctor-initials" aria-hidden="true">{doctor.initials}</span>}
        <span className="doctor-verified"><Hospital size={14} /> Hospital listing</span>
        <button className="heart-button" aria-label={`Save ${doctor.name}`}><Heart size={17} /></button>
      </div>
      <div className="doctor-info">
        <div className="doctor-name-row">
          <div><h3>{doctor.name}</h3><span>{doctor.specialty}</span></div>
        </div>
        <div className="doctor-meta"><span><MapPin size={14} />{doctor.location}</span></div>
        {(doctor.qualification || doctor.position) && (
          <p className="doctor-qualification">
            <strong>{doctor.qualification ? "Qualifications" : "Hospital role"}</strong>
            {doctor.qualification || doctor.position}
          </p>
        )}
        {doctor.photoCredit && <small className="doctor-card-photo-credit">Photo: {doctor.photoCredit}</small>}
        <div className="doctor-hospital"><span><Hospital size={13} />{doctor.hospital}</span><strong>Confirm fee</strong></div>
        <button className="doctor-profile-link" type="button" onClick={() => onProfile(doctor)}>View profile on MediConnect <ArrowRight size={13} /></button>
        <div className="doctor-card-bottom">
          <span className="availability-note">Confirm availability with hospital</span>
          <div className="doctor-actions">
            <button className="small-video" onClick={() => onVideo(doctor)}><Video size={14} /> Video</button>
            <button className="small-book" onClick={() => onBook(doctor)}>Request <ArrowUpRight size={14} /></button>
          </div>
        </div>
      </div>
    </article>
  );
}

function DoctorProfilePage({ doctor, onBack, onBook, onVideo }) {
  return (
    <main className="hospital-detail-page">
      <section className="hospital-detail-hero">
        <div className="section-wrap">
          <button className="hospital-back-button" onClick={onBack}><ArrowLeft size={16} /> Back to directory</button>
          <div className="hospital-detail-layout doctor-profile-layout">
            <div className="hospital-detail-copy">
              <span className="eyebrow">INDIAN DOCTOR PROFILE</span>
              <div className={`doctor-profile-photo ${doctor.color || ""}`}>
                {doctor.image ? <img src={doctor.image} alt={doctor.imageAlt || `${doctor.name} portrait`} /> : <span>{doctor.initials}</span>}
              </div>
              <h1>{doctor.name}</h1>
              <p>{doctor.specialty}</p>
              <div className="hospital-detail-meta">
                <span><MapPin size={15} />{doctor.location}</span>
                <span><Hospital size={15} />{doctor.hospital}</span>
              </div>
            </div>
            <section className="doctor-profile-information">
              <span className="eyebrow">PROFILE INFORMATION</span>
              <h2>{doctor.qualification ? "Qualifications" : "Hospital role"}</h2>
              <p>{doctor.qualification || doctor.position}</p>
              <p className="doctor-profile-source">Profile details are shown here on MediConnect. Confirm current details directly with the hospital.</p>
              {doctor.photoCredit && <small className="doctor-photo-credit">{doctor.photoCredit}</small>}
              <div className="doctor-profile-actions">
                <button className="primary-button" onClick={() => onBook(doctor)}>Request consultation <ArrowRight size={15} /></button>
                <button className="outline-button" onClick={() => onVideo(doctor)}><Video size={15} /> Video request</button>
              </div>
            </section>
          </div>
        </div>
      </section>
    </main>
  );
}

function BookingModal({ doctor, user, initialType = "Video call", onClose, onSave, onViewDashboard }) {
  const selectedDoctor = doctor || doctors[0];
  const visitDates = [formatVisitDate(0), formatVisitDate(1), formatVisitDate(2)];
  const [date, setDate] = useState(() => formatVisitDate(0));
  const [time, setTime] = useState("2:30 PM");
  const [type, setType] = useState(initialType);
  const [patientName, setPatientName] = useState(user?.name || "");
  const [patientEmail, setPatientEmail] = useState(user?.email || "");
  const [submitted, setSubmitted] = useState(false);
  const [savedAppointment, setSavedAppointment] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const appointment = await onSave({
        doctorId: selectedDoctor.id,
        patientName: patientName.trim(),
        patientEmail: patientEmail.trim(),
        date,
        time,
        type,
      });
      setSavedAppointment(appointment);
      setSubmitted(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your booking.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <motion.div className="modal-card" initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }}>
        <button className="modal-close" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        {submitted ? (
          <div className="success-state">
            <span className="success-icon"><Check size={26} /></span>
            <span className="eyebrow">YOU'RE ALL SET</span>
            <h2>Request saved.</h2>
            <p>Your request is in your MediConnect dashboard. It does not confirm an appointment with the hospital.</p>
            {savedAppointment?.videoRoomStatus === "ready" && <p className="secure-note">Your private Daily video room is ready.</p>}
            {savedAppointment?.videoRoomStatus === "local_preview" && <p className="local-booking-note" role="status">Demo request saved in this browser. Join opens a camera preview; no doctor is connected.</p>}
            {type === "Video call" && savedAppointment?.videoRoomStatus !== "ready" && savedAppointment?.videoRoomStatus !== "local_preview" && <p className="video-room-error" role="status">Request saved. The live video room is not ready yet; the care team can retry from the admin inbox.</p>}
            <p className="secure-note">Contact the listed hospital to confirm availability, fees, and appointment details.</p>
            <button className="outline-button full-button" onClick={onViewDashboard}>View my appointments <ArrowRight size={16} /></button>
            <button className="primary-button full-button" onClick={onClose}>Done <ArrowRight size={16} /></button>
          </div>
        ) : (
          <>
            <span className="eyebrow">LET'S GET YOU CARED FOR</span>
            <h2>Book a consultation</h2>
            <p className="modal-subtitle">Choose a preferred time and add your contact details. This request is not sent directly to the hospital.</p>
            <form onSubmit={submit}>
              <label className="field-label">Your specialist</label>
              <div className="selected-doctor">
                <span className="selected-avatar">{selectedDoctor.initials}</span>
                <span className="selected-doctor-details"><strong>{selectedDoctor.name}</strong><small>{selectedDoctor.specialty}</small><small><Hospital size={12} /> {selectedDoctor.hospital}</small><small>Fee: confirm with hospital</small></span>
                <Hospital size={18} className="selected-check" />
              </div>
              <label className="field-label" htmlFor="booking-name">Your full name</label>
              <input id="booking-name" className="form-input" value={patientName} onChange={(event) => setPatientName(event.target.value)} placeholder="e.g. Alex Morgan" autoComplete="name" required />
              <label className="field-label" htmlFor="booking-email">Email address</label>
              <input id="booking-email" className="form-input" type="email" value={patientEmail} onChange={(event) => setPatientEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" required />
              <label className="field-label">Select a day</label>
              <div className="choice-row">
                {visitDates.map((item) => <button key={item} type="button" className={`choice-chip ${date === item ? "selected" : ""}`} onClick={() => setDate(item)}>{item}</button>)}
              </div>
              <label className="field-label">Preferred time (not live availability)</label>
              <div className="choice-row time-row">
                {["2:30 PM", "3:15 PM", "4:00 PM"].map((item) => <button key={item} type="button" className={`choice-chip ${time === item ? "selected" : ""}`} onClick={() => setTime(item)}>{item}</button>)}
              </div>
              <label className="field-label">Consultation type</label>
              <div className="type-row">
                {["Video call", "In person"].map((item) => <button key={item} type="button" className={`type-choice ${type === item ? "selected" : ""}`} onClick={() => setType(item)}>{item === "Video call" ? <Video size={17} /> : <Hospital size={17} />}{item}{type === item && <Check size={15} />}</button>)}
              </div>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="primary-button full-button" type="submit" disabled={saving}>{saving ? "Saving request…" : "Save request"} <ArrowRight size={16} /></button>
              <p className="secure-note"><ShieldCheck size={14} /> No payment required. This does not reserve a hospital appointment.</p>
            </form>
          </>
        )}
      </motion.div>
    </div>
  );
}

function VideoConferenceModal({ doctor, appointment, onClose }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const mountedRef = useRef(true);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(true);
  const [requestingDevices, setRequestingDevices] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [error, setError] = useState("");

  const stopMedia = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (cameraReady && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [cameraReady]);

  const startSession = async () => {
    setError("");
    if (requestingDevices) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access requires a secure browser context. Try localhost or HTTPS.");
      return;
    }
    setRequestingDevices(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraEnabled(true);
      setMicrophoneEnabled(true);
      setSessionEnded(false);
      setCameraReady(true);
    } catch (reason) {
      if (!mountedRef.current) return;
      if (reason?.name === "NotAllowedError") {
        setError("Camera or microphone permission was denied. Allow access in your browser settings, then try again.");
      } else if (reason?.name === "NotFoundError") {
        setError("No camera or microphone was found on this device.");
      } else {
        setError(`Could not start your camera and microphone: ${reason instanceof Error ? reason.message : "Unknown device error."}`);
      }
    } finally {
      if (mountedRef.current) setRequestingDevices(false);
    }
  };

  const toggleCamera = () => {
    const enabled = !cameraEnabled;
    streamRef.current?.getVideoTracks().forEach((track) => { track.enabled = enabled; });
    setCameraEnabled(enabled);
  };

  const toggleMicrophone = () => {
    const enabled = !microphoneEnabled;
    streamRef.current?.getAudioTracks().forEach((track) => { track.enabled = enabled; });
    setMicrophoneEnabled(enabled);
  };

  const endSession = () => {
    stopMedia();
    setCameraReady(false);
    setSessionEnded(true);
  };

  const close = () => {
    stopMedia();
    onClose();
  };

  if (appointment) {
    return (
      <div className="modal-backdrop video-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}>
        <motion.div className="video-room-card daily-video-room" initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }}>
          <div className="video-room-header">
            <div><span className="eyebrow">MEDICONNECT VIDEO VISIT</span><h2>{doctor.name}</h2><p>{doctor.specialty} · {doctor.location}</p></div>
            <button className="modal-close" onClick={close} aria-label="Close video room"><X size={19} /></button>
          </div>
          {appointment.patientJoinUrl ? (
            <iframe className="daily-room-frame" src={appointment.patientJoinUrl} title={`Video appointment with ${doctor.name}`} allow="camera; microphone; fullscreen; display-capture; autoplay" />
          ) : (
            <div className="daily-room-unavailable">
              <span><Video size={25} /></span>
              <strong>Live video room not ready</strong>
              <p>{appointment.videoRoomStatus === "not_configured" ? "The care team needs to finish setting up video calls. Contact the team before your appointment." : "The care team can retry creating your room from the admin booking inbox."}</p>
            </div>
          )}
        </motion.div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop video-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <motion.div className="video-room-card" initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }}>
        <div className="video-room-header">
          <div><span className="eyebrow">MEDICONNECT VIDEO VISIT</span><h2>{doctor.name}</h2><p>{doctor.specialty} · {doctor.location}</p></div>
          <button className="modal-close" onClick={close} aria-label="Close video room"><X size={19} /></button>
        </div>
        <div className="video-room-grid">
          <div className="video-doctor-tile">
            {doctor.image ? <img src={doctor.image} alt={doctor.name} /> : <span className="video-doctor-fallback">{doctor.initials || "MD"}</span>}
            <div className="video-tile-shade" />
            <span className="doctor-offline-badge"><i /> DOCTOR NOT CONNECTED</span>
            <div className="video-tile-caption"><strong>{doctor.name}</strong><span>Specialist · MediConnect</span></div>
          </div>
          <div className={`video-patient-tile ${cameraReady && cameraEnabled ? "camera-active" : ""}`}>
            {cameraReady && cameraEnabled ? <video ref={videoRef} autoPlay playsInline muted aria-label="Your camera preview" /> : <div className="camera-placeholder"><span><Video size={25} /></span><strong>{sessionEnded ? "Camera off" : "Your camera preview"}</strong><small>{cameraReady ? "Camera is turned off" : "Enable camera and microphone to preview"}</small></div>}
            <span className="patient-tile-caption">YOU {cameraReady && !microphoneEnabled && <span>· MUTED</span>}</span>
          </div>
        </div>
        <div className="video-room-status">
          <span className={`room-status-dot ${cameraReady ? "ready" : ""}`} />
          <div><strong>{cameraReady ? "Your camera is ready" : sessionEnded ? "Session ended" : "Your video room is ready"}</strong><small>{cameraReady ? `Waiting for ${doctor.name} to join` : "Join when you're ready; your camera stays off until you allow it."}</small></div>
        </div>
        {error && <p className="video-room-error" role="alert">{error}</p>}
        <div className="video-room-controls">
          {cameraReady ? (
            <>
              <button className={`call-control ${!microphoneEnabled ? "control-off" : ""}`} onClick={toggleMicrophone} aria-label={microphoneEnabled ? "Mute microphone" : "Unmute microphone"}>{microphoneEnabled ? <Mic size={17} /> : <MicOff size={17} />}{microphoneEnabled ? "Mute" : "Unmute"}</button>
              <button className={`call-control ${!cameraEnabled ? "control-off" : ""}`} onClick={toggleCamera} aria-label={cameraEnabled ? "Turn camera off" : "Turn camera on"}><Video size={17} />{cameraEnabled ? "Camera on" : "Camera off"}</button>
              <button className="end-call-button" onClick={endSession}><PhoneOff size={16} /> End session</button>
            </>
          ) : (
            <>
              <button className="primary-button" onClick={startSession} disabled={requestingDevices}><Video size={16} /> {requestingDevices ? "Requesting device access…" : sessionEnded ? "Rejoin video room" : "Enable camera & microphone"}</button>
              <button className="call-control" onClick={close}>Close room</button>
            </>
          )}
        </div>
        <p className="video-room-disclaimer"><ShieldCheck size={14} /> Demo preview only: this static site cannot connect a live doctor. Camera and microphone permissions are requested only when you choose to enable them.</p>
      </motion.div>
    </div>
  );
}

function SignInModal({ onClose, onSignIn }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const submit = (event) => {
    event.preventDefault();
    if (!name.trim() || !email.includes("@")) {
      setError("Enter your name and a valid email address.");
      return;
    }
    onSignIn({ name: name.trim(), email: email.trim() });
    onClose();
  };
  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <motion.div className="modal-card signin-card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
        <button className="modal-close" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        <span className="eyebrow">YOUR HEALTH, IN ONE PLACE</span>
        <h2>Welcome to MediConnect</h2>
        <p className="modal-subtitle">Sign in to manage appointments and keep your care journey moving.</p>
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="signin-name">Full name</label>
          <input id="signin-name" className="form-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Alex Morgan" autoComplete="name" />
          <label className="field-label" htmlFor="signin-email">Email address</label>
          <input id="signin-email" className="form-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" />
          {error && <p className="form-error">{error}</p>}
          <button className="primary-button full-button" type="submit">Continue <ArrowRight size={16} /></button>
          <p className="secure-note"><ShieldCheck size={14} /> Demo sign-in — your details stay on this device</p>
        </form>
      </motion.div>
    </div>
  );
}

function Dashboard({ user, appointments, appointmentsLoading, appointmentsError, onBook, onVideo, onBack, onCancel, onRefresh }) {
  const [actionError, setActionError] = useState("");
  const upcomingAppointments = appointments.filter((appointment) => !["Cancelled", "Completed"].includes(appointment.status));
  const chartData = useMemo(() => ({
    labels: ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
    datasets: [{
      label: "Wellness score",
      data: [64, 70, 67, 77, 74, 86],
      fill: true,
      borderColor: "#0b918c",
      backgroundColor: (context) => {
        const gradient = context.chart.ctx.createLinearGradient(0, 0, 0, 190);
        gradient.addColorStop(0, "rgba(11,145,140,.20)");
        gradient.addColorStop(1, "rgba(11,145,140,0)");
        return gradient;
      },
      tension: 0.42,
      borderWidth: 2.5,
      pointRadius: 0,
      pointHoverRadius: 5,
    }],
  }), []);
  const chartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false }, tooltip: { backgroundColor: "#173d43", padding: 10, displayColors: false } },
    scales: {
      x: { grid: { display: false }, border: { display: false }, ticks: { color: "#91a4a6", font: { family: "DM Sans", size: 11 } } },
      y: { min: 50, max: 100, ticks: { stepSize: 25, color: "#91a4a6", font: { family: "DM Sans", size: 11 }, padding: 10 }, grid: { color: "#edf2f2" }, border: { display: false } },
    },
  }), []);
  const cancelAppointment = async (id) => {
    setActionError("");
    try {
      await onCancel(id);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not cancel this appointment.");
    }
  };

  return (
    <main className="dashboard-page">
      <div className="dashboard-shell">
        <div className="dashboard-topbar"><button className="back-link" onClick={onBack}><ArrowLeft size={16} /> Back to home</button><div className="dashboard-user"><span className="user-avatar">{user?.name?.slice(0, 1).toUpperCase() || "A"}</span><span>{user?.name || "Alex Morgan"}</span><ChevronDown size={15} /></div></div>
        <DemoModeNotice />
        <section className="dashboard-welcome">
          <div><span className="eyebrow">PATIENT DASHBOARD</span><h1>Good morning, {user?.name?.split(" ")[0] || "Alex"} <span className="wave">✦</span></h1><p>Your care journey, thoughtfully connected.</p></div>
          <button className="primary-button" onClick={() => onBook(null)}><Plus size={17} /> Book a consultation</button>
        </section>
        <div className="dashboard-stats">
          <div className="stat-card"><span className="stat-icon mint-icon"><CalendarDays size={18} /></span><span className="stat-label">UPCOMING REQUESTS</span><strong>{upcomingAppointments.length}</strong><small>Requests and confirmed visits</small></div>
          <div className="stat-card"><span className="stat-icon lavender-icon"><HeartPulse size={18} /></span><span className="stat-label">WELLNESS SCORE</span><strong>86<span className="stat-unit">/100</span></strong><small className="stat-positive">↑ 8 points this month</small></div>
          <div className="stat-card"><span className="stat-icon peach-icon"><ShieldCheck size={18} /></span><span className="stat-label">CARE PROFILE</span><strong>Complete</strong><small>Your profile is up to date</small></div>
        </div>
        <div className="dashboard-grid">
          <section className="dashboard-panel wellness-panel">
            <div className="panel-heading"><div><h2>Your wellness</h2><p>A little progress, every month.</p></div><button className="period-button">Last 6 months <ChevronDown size={14} /></button></div>
            <div className="chart-area"><Line data={chartData} options={chartOptions} /></div>
          </section>
          <section className="dashboard-panel appointment-panel">
            <div className="panel-heading"><div><h2>Upcoming requests & visits</h2><p>Saved requests and confirmed visits.</p></div><div className="appointment-panel-actions"><button className="period-button" onClick={onRefresh}>Refresh</button><button className="icon-outline" onClick={() => onBook(null)} aria-label="Save a request"><Plus size={17} /></button></div></div>
            {actionError && <p className="video-room-error" role="alert">{actionError}</p>}
            {appointmentsLoading ? <div className="empty-appointments"><strong>Loading your requests…</strong></div> : appointmentsError ? <p className="video-room-error" role="alert">{appointmentsError}</p> : upcomingAppointments.length ? <div className="appointment-list">{upcomingAppointments.slice(0, 3).map((appointment) => <article className="appointment-item" key={appointment.id}><div className="appointment-date"><strong>{appointment.date.split(",")[0].slice(0, 3)}</strong><span>{appointment.date.match(/\d+/)?.[0] || "18"}</span></div><div className="appointment-details"><strong>{appointment.doctor}</strong><span>{appointment.specialty}</span>{appointment.hospital && <span>{appointment.hospital}</span>}<span className="appointment-status">{appointment.status === "Requested" ? "Request saved · awaiting provider confirmation" : `Status: ${appointment.status || "Confirmed"}`}</span><small><Clock3 size={12} /> {appointment.time} · {appointment.type}{appointment.consultationFee ? ` · ${formatINR(appointment.consultationFee)}` : ""}</small>{appointment.type === "Video call" && <button className="appointment-join" onClick={() => onVideo(appointment)}><Video size={13} /> Join video room</button>}</div><button className="remove-appointment" title="Cancel request or visit" onClick={() => cancelAppointment(appointment.id)}><X size={15} /></button></article>)}</div> : <div className="empty-appointments"><span><CalendarDays size={20} /></span><strong>No requests or visits yet</strong><small>Save a request to start.</small><button className="text-button" onClick={() => onBook(null)}>Find a specialist <ArrowRight size={14} /></button></div>}
          </section>
        </div>
        <div className="dashboard-tip"><span><Sparkles size={17} /></span><p><strong>A small reminder:</strong> regular check-ins can make a big difference. You're doing great.</p><button onClick={() => document.getElementById("specialists")?.scrollIntoView({ behavior: "smooth" })}>Explore care <ArrowRight size={14} /></button></div>
      </div>
    </main>
  );
}

function AdminDashboard({ onBack, onLogout, cloudConfigured }) {
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creatingRoomId, setCreatingRoomId] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const sortedAppointments = appointments;
  const requestedCount = appointments.filter((appointment) => appointment.status === "Requested").length;
  const completedCount = appointments.filter((appointment) => appointment.status === "Completed").length;

  useEffect(() => {
    let active = true;
    let requestInFlight = false;
    const refresh = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const { appointments: records } = await apiRequest("/api/admin/appointments");
        if (active) {
          setAppointments(records);
          setError("");
        }
      } catch (reason) {
        if (active) setError(reason.message);
      } finally {
        requestInFlight = false;
        if (active) setLoading(false);
      }
    };
    refresh();
    const intervalId = window.setInterval(refresh, 30000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [refreshVersion]);

  const updateStatus = async (id, status) => {
    setError("");
    try {
      const { appointment } = await apiRequest(`/api/admin/appointments/${id}/status`, { method: "PATCH", body: { status } });
      setAppointments((current) => current.map((item) => item.id === id ? appointment : item));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the booking.");
    }
  };

  const createVideoRoom = async (id) => {
    setError("");
    setCreatingRoomId(id);
    try {
      const { appointment } = await apiRequest(`/api/admin/appointments/${id}/video-room`, { method: "POST", body: {} });
      setAppointments((current) => current.map((item) => item.id === id ? appointment : item));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the video room.");
    } finally {
      setCreatingRoomId("");
    }
  };

  const signOut = async () => {
    setError("");
    try {
      await onLogout();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign out.");
    }
  };

  return (
    <main className="dashboard-page admin-page">
      <div className="dashboard-shell">
        <div className="dashboard-topbar">
          <button className="back-link" onClick={onBack}><ArrowLeft size={16} /> Back to website</button>
          <div className="admin-topbar-actions"><span className="admin-mode"><ShieldCheck size={14} /> ADMIN</span><button className="back-link" onClick={signOut}>Sign out</button></div>
        </div>
        <DemoModeNotice />
        <section className="dashboard-welcome">
          <div><span className="eyebrow">CARE TEAM WORKSPACE</span><h1>Request inbox</h1><p>Review requests. Confirm appointment details directly with the hospital.</p></div>
          <span className="admin-local-badge"><ClipboardList size={15} />{cloudConfigured ? "Shared request data" : "This browser only"}</span>
        </section>
        <div className="dashboard-stats admin-stats">
          <div className="stat-card"><span className="stat-icon mint-icon"><CalendarDays size={18} /></span><span className="stat-label">ALL REQUESTS</span><strong>{appointments.length}</strong><small>{cloudConfigured ? "Saved to shared storage" : "Stored in this browser"}</small></div>
          <div className="stat-card"><span className="stat-icon lavender-icon"><Clock3 size={18} /></span><span className="stat-label">REQUESTED</span><strong>{requestedCount}</strong><small>Not yet confirmed by a hospital</small></div>
          <div className="stat-card"><span className="stat-icon peach-icon"><CheckCircle2 size={18} /></span><span className="stat-label">COMPLETED</span><strong>{completedCount}</strong><small>Care visits completed</small></div>
        </div>
        <section className="admin-bookings-panel">
          <div className="admin-panel-heading">
          <div><h2>All appointment requests</h2><p>Preferred dates are not live hospital availability.</p></div>
          <div className="admin-panel-actions"><span className="booking-count">{appointments.length} total</span><button className="period-button" onClick={() => { setLoading(true); setRefreshVersion((version) => version + 1); }}>Refresh</button></div>
          </div>
          {error && <p className="video-room-error" role="alert">{error}</p>}
          {loading ? <div className="admin-empty"><strong>Loading shared bookings…</strong></div> : sortedAppointments.length ? (
            <div className="admin-booking-list">
              {sortedAppointments.map((appointment) => (
                <article className="admin-booking-row" key={appointment.id}>
                  <div className="booking-patient">
                    <span className="user-avatar">{appointment.patientName?.slice(0, 1).toUpperCase() || "P"}</span>
                    <div><strong>{appointment.patientName || "Patient details not provided"}</strong><a href={appointment.patientEmail ? `mailto:${appointment.patientEmail}` : undefined}><Mail size={12} />{appointment.patientEmail || "No email saved"}</a></div>
                  </div>
                  <div className="booking-visit"><strong>{appointment.doctor}</strong><span>{appointment.specialty}</span>{appointment.hospital && <span>{appointment.hospital}</span>}{appointment.consultationFee && <span>Fee: {formatINR(appointment.consultationFee)}</span>}</div>
                  <div className="booking-when"><strong>{appointment.date}</strong><span><Clock3 size={12} /> {appointment.time} · {appointment.type}</span></div>
                  <label className="booking-status-control"><span>Status</span><select aria-label={`Update status for ${appointment.patientName || "patient"} booking`} value={appointment.status || "Requested"} onChange={(event) => updateStatus(appointment.id, event.target.value)}><option>Requested</option><option>Confirmed</option><option>Completed</option><option>Cancelled</option></select></label>
                  {appointment.type === "Video call" && (appointment.doctorJoinUrl
                    ? <a className="admin-video-link" href={appointment.doctorJoinUrl} target="_blank" rel="noreferrer">Join as doctor <ArrowUpRight size={13} /></a>
                    : cloudConfigured
                      ? <button className="admin-video-link" onClick={() => createVideoRoom(appointment.id)} disabled={creatingRoomId === appointment.id}>{creatingRoomId === appointment.id ? "Creating room…" : "Create video room"}</button>
                      : <span className="admin-video-link">Camera preview only</span>)}
                </article>
              ))}
            </div>
          ) : (
            <div className="admin-empty"><span><CalendarDays size={22} /></span><strong>No bookings yet</strong><p>{cloudConfigured ? "New appointments will appear here for patients on any device." : "Appointments saved in this browser will appear here."}</p><button className="text-button" onClick={onBack}>Return to the website <ArrowRight size={14} /></button></div>
          )}
        </section>
        <p className="admin-disclaimer"><ShieldCheck size={14} /> {cloudConfigured ? "Demo application: booking information is stored in shared PostgreSQL. Do not enter real patient information until production security and privacy requirements are reviewed." : "Local demo only: bookings stay in this browser and are not shared across devices."}</p>
      </div>
    </main>
  );
}

function AdminLogin({ onBack, onAuthenticate, cloudConfigured }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await onAuthenticate({ username: username.trim(), password });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="dashboard-page admin-login-page">
      <div className="dashboard-shell">
        <div className="dashboard-topbar"><button className="back-link" onClick={onBack}><ArrowLeft size={16} /> Back to website</button><span className="admin-mode"><ShieldCheck size={14} /> ADMIN SIGN IN</span></div>
        <DemoModeNotice />
        <section className="admin-login-card">
          <span className="admin-login-icon"><ShieldCheck size={23} /></span>
          <span className="eyebrow">MEDICONNECT CARE TEAM</span>
          <h1>Admin sign in</h1>
          <p>{cloudConfigured ? "Sign in to view and manage requests shared across devices." : "Local demo mode: requests are stored in this browser only."}</p>
          <form onSubmit={submit}>
            <label className="field-label" htmlFor="admin-username">Username</label>
            <input id="admin-username" className="form-input" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" placeholder="Enter admin username" required />
            <label className="field-label" htmlFor="admin-password">Password</label>
            <input id="admin-password" className="form-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Enter admin password" required />
            {error && <p className="form-error">{error}</p>}
            <button className="primary-button full-button" type="submit" disabled={submitting}>{submitting ? "Signing in…" : "Sign in to admin"} <ArrowRight size={16} /></button>
          </form>
          {!cloudConfigured && <div className="admin-demo-credentials"><strong>Local demo sign in</strong><span>Username: <code>admin</code></span><span>Password: <code>care2026-demo</code></span></div>}
          <p className="admin-disclaimer"><ShieldCheck size={14} /> {cloudConfigured ? "Admin credentials are configured in Supabase Function Secrets." : "Demo only. Do not enter real patient information."}</p>
        </section>
      </div>
    </main>
  );
}

function HospitalDetailPage({ hospital, doctors, onBack, onDoctorClick }) {
  const listedDoctors = doctors.filter((doctor) => doctor.hospital.includes(hospital.name));

  return (
    <main className="hospital-detail-page">
      <section className="hospital-detail-hero">
        <div className="section-wrap">
          <button className="hospital-back-button" onClick={onBack}><ArrowLeft size={16} /> All hospitals</button>
          <div className="hospital-detail-layout">
            <div className="hospital-detail-copy">
              <span className="eyebrow">INDIAN HOSPITAL PROFILE</span>
              <div className="hospital-detail-icon"><Hospital size={26} /></div>
              <h1>{hospital.name}</h1>
              <p>{hospital.description}</p>
              <div className="hospital-detail-meta">
                <span><MapPin size={15} />{hospital.city}, India</span>
                <span><Hospital size={15} />{hospital.category}</span>
              </div>
            </div>
            <figure className="hospital-detail-photo">
              <img src={hospital.image} alt={hospital.imageAlt} />
              <figcaption>{hospital.photoCredit}</figcaption>
            </figure>
          </div>
        </div>
      </section>

      <section className="hospital-detail-content section-wrap">
        <div className="hospital-detail-heading">
          <div><span className="eyebrow">MEDICONNECT DIRECTORY</span><h2>Hospital information</h2></div>
          <p>This page provides directory information only. MediConnect is not affiliated with this hospital.</p>
        </div>
        <div className="hospital-detail-facts">
          <article><span>Hospital</span><strong>{hospital.name}</strong></article>
          <article><span>Location</span><strong>{hospital.city}, India</strong></article>
          <article><span>Type</span><strong>{hospital.category}</strong></article>
        </div>

        <section className="hospital-doctors-section">
          <div className="hospital-detail-heading">
            <div><span className="eyebrow">PUBLIC PROFILES</span><h2>Doctors listed with this hospital</h2></div>
            <p>These are only the doctor profiles currently included in this directory.</p>
          </div>
          {listedDoctors.length ? (
            <div className="hospital-doctor-grid">
              {listedDoctors.map((doctor) => (
                <button className="hospital-doctor-card" type="button" key={doctor.id} onClick={() => onDoctorClick(doctor)}>
                  {doctor.image ? <img className="hospital-doctor-avatar" src={doctor.image} alt="" /> : <span className="hospital-doctor-avatar">{doctor.initials}</span>}
                  <div>
                    <h3>{doctor.name}</h3>
                    <strong>{doctor.specialty}</strong>
                    {(doctor.qualification || doctor.position) && <p>{doctor.qualification || doctor.position}</p>}
                  </div>
                  <span className="hospital-doctor-view">View profile</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="hospital-no-doctors"><strong>No doctor profiles listed yet</strong><span>There are currently no doctor profiles from this hospital in the MediConnect directory.</span></div>
          )}
        </section>

        <div className="hospital-detail-note">
          <ShieldCheck size={18} />
          <span><strong>Confirm details with the hospital.</strong><small>Directory information may not include every service or doctor. Fees, availability, and appointments are not confirmed here.</small></span>
        </div>
        <button className="outline-button hospital-return-button" onClick={onBack}><ArrowLeft size={15} /> Back to hospitals</button>
      </section>
    </main>
  );
}

function App() {
  const [appointments, setAppointments] = useState([]);
  const [patientTokens, setPatientTokens] = useState(() => {
    const stored = readStored("mediconnect-patient-tokens", []);
    return Array.isArray(stored) ? stored : [];
  });
  const [appointmentsLoading, setAppointmentsLoading] = useState(true);
  const [appointmentsError, setAppointmentsError] = useState("");
  const [patientRefreshVersion, setPatientRefreshVersion] = useState(0);
  const [user, setUser] = useState(() => readStored("mediconnect-user", null));
  const [modal, setModal] = useState(null);
  const [showDashboard, setShowDashboard] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedHospital, setSelectedHospital] = useState(null);
  const [selectedDoctor, setSelectedDoctor] = useState(null);

  useEffect(() => {
    let active = true;
    let requestInFlight = false;
    const refresh = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      setAppointmentsLoading(true);
      try {
        const { appointments: records } = await apiRequest("/api/patient/appointments", {
          method: "POST",
          body: { accessTokens: patientTokens, patientEmail: user?.email },
        });
        if (active) {
          setAppointments(records);
          setAppointmentsError("");
        }
      } catch (reason) {
        if (active) setAppointmentsError(reason.message);
      } finally {
        requestInFlight = false;
        if (active) setAppointmentsLoading(false);
      }
    };
    refresh();
    const intervalId = window.setInterval(refresh, 30000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [patientTokens, patientRefreshVersion, user?.email]);
  useEffect(() => {
    window.localStorage.setItem("mediconnect-patient-tokens", JSON.stringify(patientTokens));
  }, [patientTokens]);
  useEffect(() => {
    if (user) window.localStorage.setItem("mediconnect-user", JSON.stringify(user));
  }, [user]);

  const goTo = (id) => {
    setMobileMenu(false);
    setShowDashboard(false);
    setShowAdmin(false);
    if (selectedDoctor) setSelectedDoctor(null);
    if (selectedHospital) {
      setSelectedHospital(null);
      window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }), 0);
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };
  const openHospital = (hospital) => {
    setSelectedDoctor(null);
    setSelectedHospital(hospital);
    setMobileMenu(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const openDoctorProfile = (doctor) => {
    setSelectedDoctor(doctor);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const openBooking = (doctor) => setModal({ type: "booking", doctor });
  const openVideoConsultation = (doctor) => setModal({ type: "booking", doctor, consultationType: "Video call" });
  const openAppointmentVideo = (appointment) => {
    const doctor = doctors.find((candidate) => candidate.name === appointment.doctor) || {
      name: appointment.doctor,
      specialty: appointment.specialty,
      location: "MediConnect",
      initials: appointment.doctor.split(" ").map((part) => part[0]).slice(0, 2).join(""),
    };
    setModal({ type: "video", doctor, appointment: appointment.videoRoomStatus === "local_preview" ? undefined : appointment });
  };
  const openAdmin = () => {
    setSelectedHospital(null);
    setShowAdmin(true);
    setShowDashboard(false);
    setAdminAuthenticated(false);
    setMobileMenu(false);
  };
  const saveAppointment = async (appointment) => {
    const result = await apiRequest("/api/appointments", { method: "POST", body: appointment });
    setPatientTokens((current) => [...new Set([result.accessToken, ...current])].slice(0, 50));
    setAppointments((current) => [result.appointment, ...current]);
    setAppointmentsError("");
    return result.appointment;
  };
  const cancelAppointment = async (id) => {
    const { appointment } = await apiRequest(`/api/patient/appointments/${id}/cancel`, {
      method: "POST",
      body: { accessTokens: patientTokens, patientEmail: user?.email },
    });
    setAppointments((current) => current.map((item) => item.id === id ? appointment : item));
  };
  const authenticateAdmin = async ({ username, password }) => {
    const { sessionToken } = await apiRequest("/api/admin/login", { method: "POST", body: { username, password } });
    if (typeof sessionToken !== "string" || !sessionToken) throw new Error("The server did not create an admin session.");
    window.sessionStorage.setItem("mediconnect-admin-session", sessionToken);
    setAdminAuthenticated(true);
  };
  const logoutAdmin = async () => {
    window.sessionStorage.removeItem("mediconnect-admin-session");
    setAdminAuthenticated(false);
  };
  const submitSearch = (event) => {
    event.preventDefault();
    setSearchOpen(true);
    document.getElementById("specialists")?.scrollIntoView({ behavior: "smooth" });
  };

  if (showAdmin) {
    return adminAuthenticated ? (
      <AdminDashboard
        onBack={() => setShowAdmin(false)}
        onLogout={logoutAdmin}
        cloudConfigured={cloudConfigured}
      />
    ) : <AdminLogin onBack={() => setShowAdmin(false)} onAuthenticate={authenticateAdmin} cloudConfigured={cloudConfigured} />;
  }

  if (showDashboard) {
    return (
      <>
        <Dashboard
          user={user}
          appointments={appointments}
          appointmentsLoading={appointmentsLoading}
          appointmentsError={appointmentsError}
          onBook={openBooking}
          onVideo={openAppointmentVideo}
          onBack={() => setShowDashboard(false)}
          onCancel={cancelAppointment}
          onRefresh={() => setPatientRefreshVersion((version) => version + 1)}
        />
        <AnimatePresence>
          {modal?.type === "booking" && <BookingModal key={`${modal.doctor?.id || "default"}-${modal.consultationType || "default"}`} doctor={modal.doctor} user={user} initialType={modal.consultationType} onClose={() => setModal(null)} onSave={saveAppointment} onViewDashboard={() => { setModal(null); setShowDashboard(true); }} />}
          {modal?.type === "video" && <VideoConferenceModal doctor={modal.doctor} appointment={modal.appointment} onClose={() => setModal(null)} />}
        </AnimatePresence>
      </>
    );
  }

  const filteredDoctors = doctors.filter((doctor) => `${doctor.name} ${doctor.specialty} ${specialtyAliases[doctor.specialty] || ""} ${doctor.location} ${doctor.hospital}`.toLowerCase().includes(searchQuery.toLowerCase()));
  return (
    <>
      <header className="site-header">
        <nav className="nav-shell">
          <Logo onClick={() => goTo("home")} />
          <div className={`nav-links ${mobileMenu ? "nav-open" : ""}`}>
            <button onClick={() => goTo("specialists")}>Find a doctor</button>
            <button onClick={() => goTo("how-it-works")}>How it works</button>
            <button onClick={() => goTo("destinations")}>Hospitals</button>
            <button onClick={() => goTo("about")}>Our story</button>
            <div className="mobile-nav-actions"><button onClick={() => { setModal({ type: "signin" }); setMobileMenu(false); }}>Sign in</button><button className="mobile-admin-link" onClick={openAdmin}>Admin inbox</button><button className="primary-button" onClick={() => { openBooking(null); setMobileMenu(false); }}>Get started <ArrowRight size={15} /></button></div>
          </div>
          <div className="nav-actions">
            <button className="signin-button admin-nav-link" onClick={openAdmin}>Admin</button>
            <button className="signin-button" onClick={() => user ? setShowDashboard(true) : setModal({ type: "signin" })}>{user ? "My dashboard" : "Sign in"}</button>
            <button className="primary-button nav-cta" onClick={() => openBooking(null)}>Book a visit <ArrowUpRight size={15} /></button>
          </div>
          <button className="mobile-menu-button" onClick={() => setMobileMenu((open) => !open)} aria-label={mobileMenu ? "Close menu" : "Open menu"}>{mobileMenu ? <X size={21} /> : <Menu size={21} />}</button>
        </nav>
      </header>

      <DemoModeNotice />
      {selectedDoctor ? (
        <DoctorProfilePage doctor={selectedDoctor} onBack={() => setSelectedDoctor(null)} onBook={openBooking} onVideo={openVideoConsultation} />
      ) : selectedHospital ? (
        <HospitalDetailPage hospital={selectedHospital} doctors={doctors} onBack={() => goTo("destinations")} onDoctorClick={openDoctorProfile} />
      ) : (
      <main>
        <section className="hero-section" id="home">
          <div className="hero-grid-pattern" />
          <div className="hero-container">
            <div className="hero-copy">
              <div className="trust-pill"><span className="trust-pulse" /><span>INDIA-ONLY DIRECTORY</span><span className="pill-divider" /> Profiles from hospital listings</div>
              <h1>Find care<br /><span>across India.</span></h1>
              <p className="hero-description">Browse specialist profiles and leading Indian hospitals. Confirm fees, availability, and appointments directly with each hospital.</p>
              <form className="hero-search" onSubmit={submitSearch}>
                <Search size={19} />
                <input value={searchQuery} onChange={(event) => { setSearchQuery(event.target.value); setSearchOpen(Boolean(event.target.value)); }} onFocus={() => searchQuery && setSearchOpen(true)} placeholder="Doctor, specialty, or Indian city" aria-label="Search doctor, specialty, or Indian city" />
                <button type="submit" aria-label="Search"><ArrowRight size={17} /></button>
              </form>
              <div className="hero-booking-actions">
                <button className="primary-button" onClick={() => openBooking(null)}>Book a consultation <ArrowRight size={16} /></button>
                <span>Save a request; it does not reserve a hospital slot</span>
              </div>
              <div className="hero-quicklinks"><span>Specialties:</span>{["Cardiology", "Gastroenterology", "Endocrinology"].map((label) => <button key={label} onClick={() => { setSearchQuery(label); setSearchOpen(true); goTo("specialists"); }}>{label}</button>)}</div>
              <div className="hero-proof"><Hospital size={15} /><span>Public doctor profiles · India</span></div>
            </div>

            <div className="hero-visual" aria-label="Indian destination photo with MediConnect directory information">
              <div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" />
              <div className="hero-photo-wrap"><img className="hero-feature-photo" src="/images/pahalgam-valley.jpg" alt="Lidder Valley near Pahalgam in Jammu and Kashmir" /><div className="photo-shade" /></div>
              <div className="float-pill doctor-float"><span className="mini-doctor-avatar"><Stethoscope size={16} /></span><span><strong>Indian specialists</strong><small>Profiles published by hospitals</small></span></div>
              <div className="float-pill secure-float"><span className="secure-float-icon"><ShieldCheck size={17} /></span><span><strong>Check before booking</strong><small>Confirm details with the hospital</small></span></div>
              <div className="video-card">
                <div className="video-card-top"><span className="live-indicator"><i /> VIDEO REQUEST</span><span className="video-dots">•••</span></div>
                <div className="video-card-person"><span className="video-initials">IN</span><div><strong>Choose a specialist</strong><span>India · hospital-listed profiles</span></div></div>
                <div className="video-card-bottom"><span><Clock3 size={13} /> Confirm video visits first</span><button onClick={() => openVideoConsultation(doctors[0])} aria-label={`Request a video consultation with ${doctors[0].name}`}><Video size={16} /></button></div>
              </div>
              <div className="hero-sparkle sparkle-one">✦</div><div className="hero-sparkle sparkle-two">✧</div>
            </div>
          </div>
          <div className="hero-bottom">
            <div className="hero-bottom-inner"><span>INDIA HEALTH DIRECTORY</span><div className="hero-stats"><div><strong>{doctors.length}</strong><small>Hospital-listed doctors</small></div><i /><div><strong>{hospitals.length}</strong><small>Indian hospitals</small></div><i /><div><strong>IN</strong><small>India only</small></div></div><button onClick={() => goTo("specialists")}>Explore care <ArrowDownRight size={15} /></button></div>
          </div>
        </section>

        <section className="specialties-section section-wrap" id="specialties">
          <div className="specialty-intro"><span className="eyebrow">SPECIALISTS ACROSS INDIA</span><h2>Find the care<br />you need.</h2><button className="text-button" onClick={() => goTo("specialists")}>Explore doctor profiles <ArrowRight size={15} /></button></div>
          <div className="specialty-list">{specialties.map(({ icon: Icon, label, count, tint }, index) => <button className="specialty-item" key={label} onClick={() => { setSearchQuery(label); setSearchOpen(true); goTo("specialists"); }}><span className={`specialty-icon ${tint}`}><Icon size={20} /></span><span className="specialty-text"><strong>{label}</strong><small>{count}</small></span><span className="specialty-arrow"><ArrowUpRight size={16} /></span>{index < specialties.length - 1 && <span className="specialty-separator" />}</button>)}</div>
        </section>

        <section className="doctors-section" id="specialists">
          <div className="section-wrap">
            <SectionHeading eyebrow="PUBLIC HOSPITAL PROFILES" title={<>Meet specialists<br /><span>based in India.</span></>} description="Qualifications and hospital affiliations are shown here from public hospital information. Fees and schedules are not verified here." action={<button className="outline-button" onClick={() => setSearchOpen((open) => !open)}>Browse all doctors <ArrowRight size={15} /></button>} />
            {searchOpen && <div className="results-bar"><span>{searchQuery ? <>Showing specialists for <strong>“{searchQuery}”</strong></> : "All hospital-listed specialist profiles"}</span><button onClick={() => { setSearchQuery(""); setSearchOpen(false); }}>Clear search <X size={14} /></button></div>}
            <div className="doctors-grid">
              {filteredDoctors.length ? filteredDoctors.map((doctor) => <DoctorCard doctor={doctor} onBook={openBooking} onVideo={openVideoConsultation} onProfile={openDoctorProfile} key={doctor.name} />) : <div className="doctor-empty"><Search size={20} /><strong>No specialists found for “{searchQuery}”</strong><span>Try another doctor, specialty, or Indian city.</span><button className="text-button" onClick={() => setSearchQuery("")}>Show all specialists <ArrowRight size={14} /></button></div>}
            </div>
            <div className="doctor-footnote"><span><ShieldCheck size={16} /> No hospital affiliation is implied. Confirm fees, availability, and appointments directly with the hospital.</span><button onClick={() => goTo("destinations")}>Browse hospitals <ArrowRight size={14} /></button></div>
          </div>
        </section>

        <section className="how-section section-wrap" id="how-it-works">
          <div className="how-visual">
            <div className="how-image"><img src="/images/kerala-backwaters.jpg" alt="Backwaters near Nedumudy in Kerala" loading="lazy" /><div className="how-image-tint" /></div>
            <div className="care-note"><span className="care-note-icon"><HeartPulse size={17} /></span><span><strong>Use official sources</strong><small>Check the hospital listing for updates.</small></span></div>
            <div className="care-number">01<span>—</span>03</div>
          </div>
          <div className="how-content"><span className="eyebrow">HOW THIS DIRECTORY WORKS</span><h2>Review details.<br /><span>Confirm directly.</span></h2><p>MediConnect displays public doctor and hospital information. It is not connected to hospital scheduling systems.</p>
            <div className="steps-list"><div className="step"><span>01</span><div><strong>Browse doctor profiles</strong><small>Review the qualifications and hospital information shown on this website.</small></div><span className="step-check"><Check size={14} /></span></div><div className="step"><span>02</span><div><strong>Contact the hospital</strong><small>Confirm current fees, availability, and appointment arrangements directly.</small></div><span className="step-check"><Check size={14} /></span></div><div className="step"><span>03</span><div><strong>Save a MediConnect request</strong><small>The request is not a hospital booking or a confirmed video consultation.</small></div><span className="step-check"><Check size={14} /></span></div></div>
            <button className="primary-button" onClick={() => goTo("destinations")}>View Indian hospitals <ArrowRight size={16} /></button>
          </div>
        </section>

        <section className="travel-section" id="destinations">
          <div className="travel-inner section-wrap">
            <SectionHeading eyebrow="DISCOVER INDIA" title={<>Explore destinations<br /><span>across India.</span></>} description="A few places to inspire your next trip, with photos and information kept right here." />
            <div className="destination-grid">
              {indiaDestinations.map((destination) => (
                <article className="destination-card" key={destination.name}>
                  <img src={destination.image} alt={destination.imageAlt} loading="lazy" />
                  <div className="destination-card-copy">
                    <span>{destination.city}</span>
                    <h3>{destination.name}</h3>
                    <p>{destination.description}</p>
                    <small>{destination.credit}</small>
                  </div>
                </article>
              ))}
            </div>
            <div className="hospital-directory-heading">
              <span className="eyebrow">INDIAN HOSPITALS</span>
              <h3>Hospital profiles on MediConnect</h3>
              <p>Select a hospital to see its information and listed doctors on this website.</p>
            </div>
            <div className="hospital-grid">
              {hospitals.map((hospital) => (
                <button className="hospital-card" type="button" onClick={() => openHospital(hospital)} key={hospital.id}>
                  <img className="hospital-card-image" src={hospital.image} alt="" aria-hidden="true" loading="lazy" />
                  <span className="hospital-card-copy"><strong>{hospital.name}</strong><small>{hospital.city}, India</small></span>
                </button>
              ))}
            </div>
            <div className="travel-promise"><span className="promise-icon"><ShieldCheck size={19} /></span><span><strong>Confirm directly with the hospital.</strong><small>Listings, profile details, fees, and schedules may change. MediConnect does not confirm appointments or hospital partnerships.</small></span></div>
          </div>
        </section>

        <section className="quote-section" id="about">
          <div className="quote-orb" /><div className="quote-inner"><span className="eyebrow">IMPORTANT INFORMATION</span><div className="quote-mark"><Hospital size={32} /></div><blockquote>Public profiles help you research. <em>Hospitals confirm care.</em></blockquote><p className="hospital-disclaimer">MediConnect is an independent directory and demo request tool. A saved request does not reserve a slot, confirm a fee, or connect you to a listed doctor.</p></div>
        </section>

        <section className="cta-section section-wrap">
          <div className="cta-card"><div className="cta-decoration cta-decoration-one" /><div className="cta-decoration cta-decoration-two" /><div className="cta-copy"><span className="eyebrow">INDIA HEALTH DIRECTORY</span><h2>Find a specialist<br />in <em>India.</em></h2><p>Review doctor profiles on this website and confirm every detail directly with the provider.</p><button className="cta-button" onClick={() => goTo("specialists")}>Browse specialists <ArrowRight size={16} /></button></div><div className="cta-art" aria-hidden="true"><div className="cta-art-ring ring-one" /><div className="cta-art-ring ring-two" /><div className="cta-art-cross"><Plus size={53} strokeWidth={1.6} /></div><div className="cta-art-leaf leaf-one" /><div className="cta-art-leaf leaf-two" /><span className="cta-art-dot dot-one" /><span className="cta-art-dot dot-two" /></div></div>
        </section>
      </main>
      )}

      <footer className="site-footer"><div className="footer-main section-wrap"><div className="footer-brand"><Logo onClick={() => goTo("home")} /><p>An India-focused directory of public doctor profiles and hospital information.</p><div className="footer-social"><button aria-label="Instagram">ig</button><button aria-label="LinkedIn">in</button><button aria-label="Facebook">f</button></div></div><div className="footer-links"><div><strong>Explore</strong><button onClick={() => goTo("specialists")}>Find a doctor</button><button onClick={() => goTo("destinations")}>Indian hospitals</button><button onClick={() => goTo("how-it-works")}>How it works</button></div><div><strong>For your care</strong><button onClick={() => openBooking(null)}>Save a request</button><button onClick={() => user ? setShowDashboard(true) : setModal({ type: "signin" })}>Patient dashboard</button><button onClick={() => goTo("about")}>Important information</button></div><div><strong>Admin</strong><button onClick={openAdmin}>Booking inbox</button><button onClick={() => openBooking(null)}>New request</button></div></div></div><div className="footer-bottom section-wrap"><span>© 2026 MediConnect Health, Inc.</span><span><button>Privacy</button><button>Terms</button><button><MapPin size={13} /> India · INR <ChevronDown size={13} /></button></span><span className="footer-made">India health directory <Heart size={12} fill="currentColor" /></span></div></footer>

      <AnimatePresence>
        {modal?.type === "booking" && <BookingModal key={`${modal.doctor?.id || "default"}-${modal.consultationType || "default"}`} doctor={modal.doctor} user={user} initialType={modal.consultationType} onClose={() => setModal(null)} onSave={saveAppointment} onViewDashboard={() => { setModal(null); setShowDashboard(true); }} />}
        {modal?.type === "signin" && <SignInModal onClose={() => setModal(null)} onSignIn={setUser} />}
        {modal?.type === "video" && <VideoConferenceModal doctor={modal.doctor} appointment={modal.appointment} onClose={() => setModal(null)} />}
      </AnimatePresence>
    </>
  );
}

export default App;

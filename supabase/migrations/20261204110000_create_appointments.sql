create table if not exists public.appointments (
  id uuid primary key,
  patient_name text not null,
  patient_email text not null,
  doctor_id text not null,
  doctor_name text not null,
  specialty text not null,
  hospital text not null,
  consultation_fee integer,
  visit_date text not null,
  visit_time text not null,
  consultation_type text not null check (consultation_type in ('Video call', 'In person')),
  status text not null default 'Requested' check (status in ('Requested', 'Confirmed', 'Completed', 'Cancelled')),
  patient_token_hash text not null unique,
  video_room_status text not null check (video_room_status in ('pending', 'ready', 'failed', 'not_applicable', 'not_configured')),
  daily_room_url text,
  patient_meeting_token text,
  doctor_meeting_token text,
  created_at timestamptz not null default now()
);

create index if not exists appointments_created_at_idx on public.appointments (created_at desc);

alter table public.appointments enable row level security;
revoke all on public.appointments from anon, authenticated;
grant all on public.appointments to service_role;
